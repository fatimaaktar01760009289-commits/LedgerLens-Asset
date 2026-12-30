import "dotenv/config";
import express, { Request, Response, NextFunction } from "express";
import session from "express-session";
import pgSession from "connect-pg-simple";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { PrismaClient, Prisma, MembershipRole, AuditAction, InvoiceStatus, TransactionStatus } from "@prisma/client";
import { z } from "zod";
import { parse } from "csv-parse/sync";
import crypto from "node:crypto";
import path from "node:path";

const required = ["DATABASE_URL", "SESSION_SECRET"] as const;
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
if (process.env.NODE_ENV === "production") {
  if (!process.env.APP_ORIGIN || process.env.SESSION_SECRET!.length < 32 || process.env.COOKIE_SECURE !== "true") {
    throw new Error("Production requires APP_ORIGIN, SESSION_SECRET >= 32 chars and COOKIE_SECURE=true");
  }
  let configuredOrigin:URL;
  try{configuredOrigin=new URL(process.env.APP_ORIGIN)}catch{throw new Error("Production APP_ORIGIN must be a valid HTTPS origin")}
  if(configuredOrigin.protocol!=="https:"||configuredOrigin.origin!==process.env.APP_ORIGIN) {
    throw new Error("Production APP_ORIGIN must be the exact HTTPS origin without a path");
  }
}
const prisma = new PrismaClient();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
const PgStore = pgSession(session);
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], fontSrc: ["'self'", "data:"], objectSrc: ["'none'"],
  frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"]
} } }));
app.use((req,res,next) => {
  const origin = req.get("origin");
  const unsafeMethod=["POST","PUT","PATCH","DELETE"].includes(req.method);
  if(unsafeMethod&&!origin){res.status(403).json({error:"Origin header is required for state-changing requests"});return;}
  if (origin) {
    let expected: string;
    try { expected = new URL(process.env.APP_ORIGIN || `${req.protocol}://${req.get("host")}`).origin; }
    catch { res.status(500).json({error:"Server origin configuration is invalid"}); return; }
    if (origin !== expected) { res.status(403).json({error:"Cross-origin request blocked"}); return; }
  }
  next();
});
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(session({
  name: "ledgerlens.sid",
  store: new PgStore({ pool, tableName: "app_sessions", createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET!,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.COOKIE_SECURE === "true", sameSite: "lax", maxAge: 8 * 60 * 60 * 1000 }
}));
app.get("/", (_req,res) => res.sendFile(path.join(process.cwd(), "index.html")));
app.get("/app.js", (_req,res) => res.sendFile(path.join(process.cwd(), "public", "app.js")));
app.use("/api", (_req,res,next) => { res.setHeader("Cache-Control","no-store"); next(); });
declare module "express-session" { interface SessionData { userId?: string; organizationId?: string } }
type AuthedRequest = Request & { userId: string; organizationId: string; role: MembershipRole };
const asyncRoute = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void fn(req, res, next).catch(next); };
const auth = asyncRoute(async (req, res, next) => {
  const userId = req.session.userId, organizationId = req.session.organizationId;
  if (!userId || !organizationId) { res.status(401).json({ error: "Authentication required" }); return; }
  const membership = await prisma.membership.findFirst({ where: { userId, organizationId, user: { disabledAt: null } } });
  if (!membership) { req.session.destroy(() => undefined); res.status(401).json({ error: "Session is no longer valid" }); return; }
  Object.assign(req, { userId, organizationId, role: membership.role });
  next();
});
const org = (req: Request) => (req as AuthedRequest).organizationId;
const actor = (req: Request) => (req as AuthedRequest).userId;
const role = (req: Request) => (req as AuthedRequest).role;
const routeParam = (req: Request, key: string): string => { const value=req.params[key]; if(typeof value!=="string") throw new Error("Invalid route parameter"); return value; };
const audit = (req: Request, action: AuditAction, entityType: string, entityId?: string, metadata?: Prisma.InputJsonValue) =>
  prisma.auditLog.create({ data: { organizationId: org(req), actorId: actor(req), action, entityType, entityId, metadata, ipAddress: req.ip } });
const adminOnly = (req: Request, res: Response, next: NextFunction) => {
  if (role(req) !== "OWNER" && role(req) !== "ADMIN") { res.status(403).json({ error: "Insufficient permissions" }); return; }
  next();
};
const ownerOnly = (req: Request, res: Response, next: NextFunction) => {
  if (role(req) !== "OWNER") { res.status(403).json({ error: "Workspace owner permission required" }); return; }
  next();
};
const amount = z.coerce.number().finite().positive().max(999999999999).refine(v=>Math.abs(v*100-Math.round(v*100))<0.0000001,"Amount must have at most two decimal places");
const lineItemInput = z.object({
  description: z.string().trim().min(1).max(250),
  quantity: z.coerce.number().finite().positive().max(1000000).refine(v=>Math.abs(v*1000-Math.round(v*1000))<0.0000001,"Quantity may have at most three decimal places"),
  unitPrice: amount
});
const invoiceInput = z.object({
  number: z.string().trim().min(1).max(80), customerId: z.string().optional().nullable(),
  issueDate: z.coerce.date(), dueDate: z.coerce.date().optional().nullable(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).default("USD"), total: amount,
  lineItems: z.array(lineItemInput).min(1).max(100).optional(),
  notes: z.string().max(4000).optional().nullable(), status: z.enum(["DRAFT","SENT","VOID"]).default("DRAFT")
});
const lineItemsTotal = (items: z.infer<typeof lineItemInput>[]) => items.reduce((sum,item)=>sum+Math.round(item.quantity*item.unitPrice*100)/100,0);
const prismaLineItems = (items: z.infer<typeof lineItemInput>[]) => items.map(item=>({
  description:item.description,quantity:new Prisma.Decimal(item.quantity),unitPrice:new Prisma.Decimal(item.unitPrice),
  lineTotal:new Prisma.Decimal(Math.round(item.quantity*item.unitPrice*100)/100)
}));
const csvCell = (v: unknown) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();
const fingerprint = (date: string, description: string, amountValue: string, ref: string, currency: string = "USD") =>
  crypto.createHash("sha256").update([date, description.toLowerCase().trim(), amountValue, ref, currency].join("|")).digest("hex");
const recalcInvoice = async (tx: Prisma.TransactionClient, organizationId: string, invoiceId: string) => {
  const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId }, include: { payments: true } });
  if (!invoice) throw new Error("Invoice not found");
  const paid = invoice.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
  const total = Number(invoice.total);
  const status: InvoiceStatus = invoice.status === "VOID" ? "VOID" : paid >= total ? "PAID" : paid > 0 ? "PARTIAL" : invoice.status === "DRAFT" ? "DRAFT" : "SENT";
  await tx.invoice.update({ where: { id: invoiceId }, data: { status } });
  return { paid, balance: Math.max(0, total - paid), status };
};
app.get("/healthz", asyncRoute(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: "ok", database: "ok", commit: process.env.RENDER_GIT_COMMIT || null });
}));
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }));
app.use("/api/invites",rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));
app.use("/api/import",rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false}));
app.use("/api/backup/restore",rateLimit({windowMs:60*60*1000,limit:3,standardHeaders:true,legacyHeaders:false}));
app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().trim().min(2).max(100), email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(12).max(128), organizationName: z.string().trim().min(2).max(120) }).parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const result = await prisma.$transaction(async tx => {
    const user = await tx.user.create({ data: { name: input.name, email: input.email, passwordHash } });
    const organization = await tx.organization.create({ data: { name: input.organizationName } });
    await tx.membership.create({ data: { userId: user.id, organizationId: organization.id, role: "OWNER" } });
    return { user, organization };
  });
  await new Promise<void>((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.userId = result.user.id; req.session.organizationId = result.organization.id;
  await new Promise<void>((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
  res.status(201).json({ user: { id: result.user.id, name: result.user.name, email: result.user.email }, organization: result.organization });
}));
app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email().transform(v => v.toLowerCase()), password: z.string().min(1).max(128), organizationId: z.string().optional() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || user.disabledAt || !(await bcrypt.compare(input.password, user.passwordHash))) { res.status(401).json({ error: "Invalid email or password" }); return; }
  const memberships = await prisma.membership.findMany({ where: { userId: user.id } });
  const membership = input.organizationId ? memberships.find(m => m.organizationId === input.organizationId) : memberships[0];
  if (!membership) { res.status(403).json({ error: "No workspace access" }); return; }
  await new Promise<void>((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.userId = user.id; req.session.organizationId = membership.organizationId;
  await new Promise<void>((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
  await prisma.auditLog.create({data:{organizationId:membership.organizationId,actorId:user.id,action:"LOGIN",entityType:"Session",ipAddress:req.ip}});
  res.json({ user: { id: user.id, name: user.name, email: user.email }, organizationId: membership.organizationId, role: membership.role });
}));
app.post("/api/auth/logout", auth, asyncRoute(async (req, res) => {
  await new Promise<void>((resolve, reject) => req.session.destroy(err => err ? reject(err) : resolve()));
  await prisma.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"LOGOUT",entityType:"Session",ipAddress:req.ip}});
  res.clearCookie("ledgerlens.sid", { httpOnly: true, secure: process.env.COOKIE_SECURE === "true", sameSite: "lax" });
  res.status(204).end();
}));
app.post("/api/auth/change-password",auth,asyncRoute(async(req,res)=>{
  const input=z.object({currentPassword:z.string().min(1).max(128),newPassword:z.string().min(12).max(128)}).parse(req.body);
  if(input.currentPassword===input.newPassword){res.status(400).json({error:"Choose a new password different from the current password"});return;}
  const user=await prisma.user.findUnique({where:{id:actor(req)}});
  if(!user||!await bcrypt.compare(input.currentPassword,user.passwordHash)){res.status(401).json({error:"Current password is incorrect"});return;}
  const passwordHash=await bcrypt.hash(input.newPassword,12);
  await prisma.$transaction(async tx=>{
    await tx.user.update({where:{id:user.id},data:{passwordHash}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:user.id,action:"UPDATE",entityType:"User",entityId:user.id,metadata:{event:"PASSWORD_CHANGED_AND_SESSIONS_REVOKED"},ipAddress:req.ip}});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  await pool.query('DELETE FROM "app_sessions" WHERE sess->>\'userId\'=$1',[user.id]);
  await new Promise<void>((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));
  req.session.userId=user.id;req.session.organizationId=org(req);
  await new Promise<void>((resolve,reject)=>req.session.save(err=>err?reject(err):resolve()));
  res.json({success:true,sessionsRevoked:true});
}));
app.get("/api/me", auth, asyncRoute(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: actor(req) }, select: { id: true, name: true, email: true } });
  const workspace = await prisma.organization.findUnique({ where: { id: org(req) }, select: { id: true, name: true, baseCurrency: true } });
  res.json({ user, workspace, role: role(req) });
}));
app.patch("/api/org", auth, adminOnly, asyncRoute(async(req,res) => {
  const x=z.object({name:z.string().trim().min(2).max(120),baseCurrency:z.string().regex(/^[A-Z]{3}$/)}).parse(req.body);
  const row=await prisma.organization.update({where:{id:org(req)},data:{name:x.name,baseCurrency:x.baseCurrency}});
  await audit(req,"UPDATE","Organization",row.id,{name:x.name,baseCurrency:x.baseCurrency});
  res.json(row);
}));
app.get("/api/memberships", auth, asyncRoute(async(req,res) => {
  const rows=await prisma.membership.findMany({where:{userId:actor(req)},include:{organization:{select:{id:true,name:true,baseCurrency:true}}}});
  res.json(rows.map(m=>({id:m.organization.id,name:m.organization.name,baseCurrency:m.organization.baseCurrency,role:m.role})));
}));
app.post("/api/org/switch", auth, asyncRoute(async(req,res) => {
  const x=z.object({organizationId:z.string().min(1)}).parse(req.body);
  const membership=await prisma.membership.findFirst({where:{userId:actor(req),organizationId:x.organizationId}});
  if(!membership){res.status(403).json({error:"Workspace access denied"});return;}
  req.session.organizationId=membership.organizationId;
  await new Promise<void>((resolve,reject)=>req.session.save(err=>err?reject(err):resolve()));
  await audit(req,"UPDATE","WorkspaceSession",membership.organizationId);
  res.json({organizationId:membership.organizationId,role:membership.role});
}));
app.get("/api/customers", auth, asyncRoute(async (req, res) => res.json(await prisma.customer.findMany({ where: { organizationId: org(req) }, orderBy: { name: "asc" } }))));
app.post("/api/customers", auth, asyncRoute(async (req, res) => {
  const x = z.object({ name: z.string().trim().min(1).max(160), email: z.string().email().optional().nullable(), phone: z.string().max(50).optional().nullable(), notes: z.string().max(4000).optional().nullable() }).parse(req.body);
  const row = await prisma.customer.create({ data: { ...x, organizationId: org(req) } });
  await audit(req, "CREATE", "Customer", row.id); res.status(201).json(row);
}));
const customerInput=z.object({
  name:z.string().trim().min(1).max(160),
  email:z.union([z.string().email().max(254),z.literal("")]).optional().nullable(),
  phone:z.string().max(50).optional().nullable(),
  notes:z.string().max(4000).optional().nullable()
});
app.patch("/api/customers/:id",auth,asyncRoute(async(req,res)=>{
  const x=customerInput.partial().parse(req.body),id=routeParam(req,"id");
  const existing=await prisma.customer.findFirst({where:{id,organizationId:org(req)}});
  if(!existing){res.status(404).json({error:"Customer not found"});return;}
  const row=await prisma.customer.update({where:{id:existing.id},data:{...x,email:x.email===""?null:x.email}});
  await audit(req,"UPDATE","Customer",row.id);
  res.json(row);
}));
app.delete("/api/customers/:id",auth,asyncRoute(async(req,res)=>{
  const id=routeParam(req,"id");
  const existing=await prisma.customer.findFirst({where:{id,organizationId:org(req)}});
  if(!existing){res.status(404).json({error:"Customer not found"});return;}
  const invoices=await prisma.invoice.count({where:{organizationId:org(req),customerId:id}});
  if(invoices>0){res.status(409).json({error:"Customer has linked invoices. Move those invoices to another customer before deleting."});return;}
  await prisma.customer.delete({where:{id}});
  await audit(req,"DELETE","Customer",id);
  res.status(204).end();
}));
app.get("/api/org/members",auth,adminOnly,asyncRoute(async(req,res)=>{
  const rows=await prisma.membership.findMany({where:{organizationId:org(req)},include:{user:{select:{id:true,name:true,email:true,disabledAt:true}}},orderBy:{createdAt:"asc"}});
  res.json(rows.map(m=>({userId:m.user.id,name:m.user.name,email:m.user.email,role:m.role,disabled:!!m.user.disabledAt,createdAt:m.createdAt})));
}));
app.post("/api/org/members",auth,adminOnly,asyncRoute(async(req,res)=>{
  const x=z.object({email:z.string().email().max(254).transform(v=>v.toLowerCase()),role:z.enum(["ADMIN","MEMBER"]).default("MEMBER")}).parse(req.body);
  if(x.role==="ADMIN"&&role(req)!=="OWNER"){res.status(403).json({error:"Only the workspace owner can add administrators"});return;}
  const user=await prisma.user.findUnique({where:{email:x.email}});
  if(!user||user.disabledAt){res.status(404).json({error:"That user has not registered an active LedgerLens account yet. No email invitation was sent."});return;}
  const row=await prisma.membership.create({data:{userId:user.id,organizationId:org(req),role:x.role}});
  await audit(req,"CREATE","Membership",row.id,{memberEmail:user.email,role:x.role});
  res.status(201).json({userId:user.id,name:user.name,email:user.email,role:row.role});
}));
app.delete("/api/org/members/:userId",auth,ownerOnly,asyncRoute(async(req,res)=>{
  const userId=routeParam(req,"userId");
  const member=await prisma.membership.findFirst({where:{userId,organizationId:org(req)}});
  if(!member){res.status(404).json({error:"Workspace member not found"});return;}
  if(member.role==="OWNER"){res.status(409).json({error:"The owner membership cannot be removed. Transfer ownership first."});return;}
  await prisma.membership.delete({where:{id:member.id}});
  await audit(req,"DELETE","Membership",member.id);
  res.status(204).end();
}));
app.get("/api/org/invites",auth,adminOnly,asyncRoute(async(req,res)=>{
  const invites=await prisma.organizationInvite.findMany({
    where:{organizationId:org(req),acceptedAt:null,expiresAt:{gt:new Date()}},
    select:{id:true,email:true,role:true,expiresAt:true,createdAt:true},
    orderBy:{createdAt:"desc"}
  });
  res.json(invites);
}));
app.post("/api/org/invites",auth,adminOnly,asyncRoute(async(req,res)=>{
  const input=z.object({email:z.string().email().max(254).transform(v=>v.toLowerCase()),role:z.enum(["ADMIN","MEMBER"]).default("MEMBER")}).parse(req.body);
  if(input.role==="ADMIN"&&role(req)!=="OWNER"){res.status(403).json({error:"Only the workspace owner can invite administrators"});return;}
  const existingUser=await prisma.user.findUnique({where:{email:input.email}});
  if(existingUser){
    const membership=await prisma.membership.findFirst({where:{userId:existingUser.id,organizationId:org(req)}});
    if(membership){res.status(409).json({error:"This user is already a member of the workspace"});return;}
  }
  const token=crypto.randomBytes(32).toString("base64url");
  const tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  const now=new Date(),expiresAt=new Date(now.getTime()+7*24*60*60*1000);
  const invite=await prisma.$transaction(async tx=>{
    await tx.organizationInvite.deleteMany({where:{organizationId:org(req),email:input.email,acceptedAt:null,expiresAt:{lte:now}}});
    const activeInvite=await tx.organizationInvite.findFirst({where:{organizationId:org(req),email:input.email,acceptedAt:null}});
    if(activeInvite)throw new Error("An active invitation already exists for this email");
    const row=await tx.organizationInvite.create({data:{
      organizationId:org(req),email:input.email,role:input.role,tokenHash,expiresAt,createdBy:actor(req)
    }});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"CREATE",entityType:"OrganizationInvite",entityId:row.id,metadata:{email:input.email,role:input.role,expiresAt:expiresAt.toISOString()},ipAddress:req.ip}});
    return row;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  const base=process.env.APP_ORIGIN||`${req.protocol}://${req.get("host")}`;
  const inviteUrl=new URL("/",base);
  inviteUrl.searchParams.set("invite",token);
  res.status(201).json({id:invite.id,email:invite.email,role:invite.role,expiresAt:invite.expiresAt,inviteUrl:inviteUrl.toString()});
}));
app.delete("/api/org/invites/:id",auth,adminOnly,asyncRoute(async(req,res)=>{
  const id=routeParam(req,"id");
  const invite=await prisma.organizationInvite.findFirst({where:{id,organizationId:org(req),acceptedAt:null}});
  if(!invite){res.status(404).json({error:"Pending invitation not found"});return;}
  await prisma.$transaction(async tx=>{
    await tx.organizationInvite.delete({where:{id:invite.id}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"DELETE",entityType:"OrganizationInvite",entityId:invite.id,metadata:{email:invite.email},ipAddress:req.ip}});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  res.status(204).end();
}));
app.get("/api/invites/:token",asyncRoute(async(req,res)=>{
  const token=routeParam(req,"token");
  if(!/^[A-Za-z0-9_-]{40,60}$/.test(token)){res.status(404).json({error:"Invitation not found or expired"});return;}
  const tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  const invite=await prisma.organizationInvite.findFirst({
    where:{tokenHash,acceptedAt:null,expiresAt:{gt:new Date()}},
    include:{organization:{select:{name:true}},creator:{select:{name:true}}}
  });
  if(!invite){res.status(404).json({error:"Invitation not found or expired"});return;}
  const existingUser=await prisma.user.findUnique({where:{email:invite.email},select:{id:true,name:true,disabledAt:true}});
  if(existingUser?.disabledAt){res.status(403).json({error:"This account is disabled. Contact the workspace owner."});return;}
  res.json({email:invite.email,role:invite.role,organizationName:invite.organization.name,invitedBy:invite.creator.name,expiresAt:invite.expiresAt,existingUser:!!existingUser,existingName:existingUser?.name??null});
}));
app.post("/api/invites/accept",asyncRoute(async(req,res)=>{
  const input=z.object({token:z.string().min(40).max(60),name:z.string().trim().min(2).max(100).optional(),password:z.string().min(12).max(128)}).parse(req.body);
  const tokenHash=crypto.createHash("sha256").update(input.token).digest("hex");
  const now=new Date();
  const result=await prisma.$transaction(async tx=>{
    const invite=await tx.organizationInvite.findFirst({where:{tokenHash,acceptedAt:null,expiresAt:{gt:now}}});
    if(!invite)throw new Error("Invitation not found or expired");
    let user=await tx.user.findUnique({where:{email:invite.email}});
    if(user){
      if(user.disabledAt)throw new Error("Account is disabled");
      if(!await bcrypt.compare(input.password,user.passwordHash))throw new Error("Existing account password is invalid");
    }else{
      if(!input.name)throw new Error("Your name is required to create an account");
      user=await tx.user.create({data:{email:invite.email,name:input.name,passwordHash:await bcrypt.hash(input.password,12)}});
    }
    let membership=await tx.membership.findFirst({where:{userId:user.id,organizationId:invite.organizationId}});
    if(!membership){
      membership=await tx.membership.create({data:{userId:user.id,organizationId:invite.organizationId,role:invite.role}});
    }
    await tx.organizationInvite.update({where:{id:invite.id},data:{acceptedAt:now}});
    await tx.auditLog.create({data:{organizationId:invite.organizationId,actorId:user.id,action:"CREATE",entityType:"Membership",entityId:membership.id,metadata:{invitationId:invite.id,email:invite.email,role:membership.role},ipAddress:req.ip}});
    const organization=await tx.organization.findUniqueOrThrow({where:{id:invite.organizationId},select:{id:true,name:true,baseCurrency:true}});
    return {user,organization,role:membership.role};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  const currentSessionUserId=req.session.userId;
  const mayAuthenticate=!currentSessionUserId||currentSessionUserId===result.user.id;
  if(mayAuthenticate){
    await new Promise<void>((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));
    req.session.userId=result.user.id;
    req.session.organizationId=result.organization.id;
    await new Promise<void>((resolve,reject)=>req.session.save(err=>err?reject(err):resolve()));
  }
  res.status(201).json({
    accepted:true,
    authenticated:mayAuthenticate,
    user:{id:result.user.id,name:result.user.name,email:result.user.email},
    workspace:result.organization,role:result.role
  });
}));
app.get("/api/invoices", auth, asyncRoute(async (req, res) => {
  const rows = await prisma.invoice.findMany({ where: { organizationId: org(req) }, include: { customer: true, payments: { include: { transaction: { select: { id: true, externalRef: true, description: true } } } }, lineItems: true }, orderBy: { createdAt: "desc" } });
  res.json(rows.map(i => ({ ...i, paid: i.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0), balance: Math.max(0,Number(i.total)-i.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0)) })));
}));
app.post("/api/invoices", auth, asyncRoute(async (req, res) => {
  const x = invoiceInput.parse(req.body);
  if (x.customerId && !await prisma.customer.findFirst({ where: { id: x.customerId, organizationId: org(req) } })) { res.status(400).json({ error: "Customer does not belong to this workspace" }); return; }
  const items=x.lineItems??[{description:"Services",quantity:1,unitPrice:x.total}];
  const computedTotal=lineItemsTotal(items);
  if(Math.abs(computedTotal-x.total)>0.005)throw new Error("Invoice line items must equal the invoice total");
  const {lineItems:_discard,...fields}=x;
  const row = await prisma.invoice.create({ data: { ...fields, organizationId: org(req), total: new Prisma.Decimal(x.total), lineItems:{create:prismaLineItems(items)} }, include:{customer:true,lineItems:true} });
  await audit(req, "CREATE", "Invoice", row.id); res.status(201).json(row);
}));
app.patch("/api/invoices/:id", auth, asyncRoute(async (req, res) => {
  const x = invoiceInput.partial().parse(req.body);
  const id=routeParam(req,"id");
  if (x.customerId && !await prisma.customer.findFirst({ where: { id: x.customerId, organizationId: org(req) } })) { res.status(400).json({ error: "Customer does not belong to this workspace" }); return; }
  const nextTotal=x.total??(x.lineItems?lineItemsTotal(x.lineItems):undefined);
  if(x.lineItems&&x.total!==undefined&&Math.abs(lineItemsTotal(x.lineItems)-x.total)>0.005)throw new Error("Invoice line items must equal the invoice total");
  await prisma.$transaction(async tx=>{
    const existing=await tx.invoice.findFirst({where:{id,organizationId:org(req)},include:{payments:true,lineItems:true}});
    if(!existing)throw new Error("Invoice not found");
    const paid=existing.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
    if(existing.status==="VOID"&&Object.keys(x).some(key=>key!=="status"||x.status!=="VOID"))throw new Error("Voided invoices are locked; delete only if no payments remain");
    if(x.status==="VOID"&&paid>0.005)throw new Error("Reverse all recorded payments before voiding this invoice");
    if(existing.status==="VOID"&&x.status!==undefined&&x.status!=="VOID")throw new Error("A voided invoice cannot be reactivated");
    if(existing.payments.length&&x.currency!==undefined&&x.currency!==existing.currency)throw new Error("Invoice currency cannot change after payments are recorded");
    if(nextTotal!==undefined&&nextTotal+0.000001<paid)throw new Error("Invoice total cannot be reduced below recorded payments");
    const storedLineTotal=existing.lineItems.reduce((sum,line)=>sum+Number(line.lineTotal),0);
    if(x.total!==undefined&&!x.lineItems&&existing.lineItems.length&&Math.abs(storedLineTotal-x.total)>0.005)throw new Error("Invoice total must equal its line items; update the line items and total together");
    const {lineItems:_discard,...fields}=x;
    await tx.invoice.update({where:{id:existing.id},data:{...fields,total:nextTotal===undefined?undefined:new Prisma.Decimal(nextTotal)}});
    if(x.lineItems){
      await tx.invoiceLineItem.deleteMany({where:{invoiceId:existing.id}});
      await tx.invoiceLineItem.createMany({data:prismaLineItems(x.lineItems).map(item=>({...item,invoiceId:existing.id}))});
    }
    await recalcInvoice(tx,org(req),existing.id);
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  const updated=await prisma.invoice.findFirstOrThrow({where:{id,organizationId:org(req)},include:{customer:true,payments:true,lineItems:true}});
  await audit(req, "UPDATE", "Invoice", id);
  res.json(updated);
}));
app.delete("/api/invoices/:id", auth, asyncRoute(async (req, res) => {
  const row = await prisma.invoice.findFirst({ where: { id: routeParam(req,"id"), organizationId: org(req) }, include: { payments: true } });
  if (!row) { res.status(404).json({ error: "Invoice not found" }); return; }
  if (row.payments.length) { res.status(409).json({ error: "Invoices with payments cannot be deleted; mark them void instead" }); return; }
  await prisma.invoice.delete({ where: { id: row.id } }); await audit(req, "DELETE", "Invoice", row.id); res.status(204).end();
}));
app.post("/api/invoices/:id/payments", auth, asyncRoute(async (req, res) => {
  const x = z.object({ amount, transactionId: z.string().optional().nullable(), paidAt: z.coerce.date().default(new Date()), note: z.string().max(1000).optional() }).parse(req.body);
  const result = await prisma.$transaction(async tx => {
    const invoice = await tx.invoice.findFirst({ where: { id: routeParam(req,"id"), organizationId: org(req) }, include: { payments: true } });
    if (!invoice || invoice.status === "VOID") throw new Error("Invoice unavailable");
    const paid = invoice.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
    if (x.amount > Number(invoice.total)-paid+0.000001) throw new Error("Payment exceeds the outstanding balance");
    let bankTx:null|{id:string;amount:Prisma.Decimal;currency:string;status:TransactionStatus}=null;
    if(x.transactionId){
      bankTx=await tx.bankTransaction.findFirst({where:{id:x.transactionId,organizationId:org(req)}});
      if(!bankTx)throw new Error("Transaction not found in this workspace");
      if(Number(bankTx.amount)<=0)throw new Error("Only incoming transactions can be linked to invoice payments");
      if(bankTx.currency!==invoice.currency)throw new Error("Transaction and invoice currencies do not match");
      if(bankTx.status==="IGNORED")throw new Error("Ignored transactions must be restored before applying payments");
      const linked=await tx.payment.findMany({where:{transactionId:bankTx.id,reversedAt:null}});
      const already=linked.reduce((sum,p)=>sum+Number(p.amount),0);
      if(x.amount>Number(bankTx.amount)-already+0.000001)throw new Error("Payment exceeds the remaining transaction amount");
    }
    const payment = await tx.payment.create({ data: { organizationId: org(req), invoiceId: invoice.id, transactionId: x.transactionId, amount: new Prisma.Decimal(x.amount), paidAt: x.paidAt, note: x.note } });
    const summary = await recalcInvoice(tx, org(req), invoice.id);
    if (bankTx) {
      const txPayments = await tx.payment.findMany({ where: { transactionId: bankTx.id, reversedAt: null } });
      const sum = txPayments.reduce((total,p)=>total+Number(p.amount),0);
      await tx.bankTransaction.update({ where: { id: bankTx.id }, data: { status: sum >= Number(bankTx.amount)-0.000001 ? "MATCHED" : "PARTIALLY_MATCHED" } });
    }
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"PAYMENT_APPLIED",entityType:"Payment",entityId:payment.id,metadata:{invoiceId:invoice.id,amount:x.amount},ipAddress:req.ip}});
    return { payment, summary };
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.status(201).json(result);
}));
app.get("/api/transactions", auth, asyncRoute(async (req, res) => res.json(await prisma.bankTransaction.findMany({ where: { organizationId: org(req) }, include: { payments: true }, orderBy: { date: "desc" } }))));
app.post("/api/transactions", auth, asyncRoute(async (req, res) => {
  const x = z.object({ date: z.coerce.date(), description: z.string().trim().min(1).max(500), amount: z.coerce.number().finite().refine(v=>v!==0&&Math.abs(v*100-Math.round(v*100))<0.0000001), currency: z.string().regex(/^[A-Z]{3}$/).default("USD"), externalRef: z.string().max(160).optional() }).parse(req.body);
  const fp = fingerprint(x.date.toISOString().slice(0,10), x.description, String(x.amount), x.externalRef ?? "", x.currency);
  const existing = await prisma.bankTransaction.findUnique({ where: { organizationId_fingerprint: { organizationId: org(req), fingerprint: fp } } });
  if (existing) { res.status(409).json({ error: "Duplicate transaction", duplicateId: existing.id }); return; }
  const row = await prisma.bankTransaction.create({ data: { ...x, organizationId: org(req), fingerprint: fp, amount: new Prisma.Decimal(x.amount) } });
  await audit(req, "CREATE", "BankTransaction", row.id); res.status(201).json(row);
}));
app.patch("/api/transactions/:id",auth,asyncRoute(async(req,res)=>{
  const input=z.object({
    date:z.coerce.date().optional(),
    description:z.string().trim().min(1).max(500).optional(),
    amount:z.coerce.number().finite().refine(value=>value!==0&&Math.abs(value*100-Math.round(value*100))<0.0000001).optional(),
    currency:z.string().regex(/^[A-Z]{3}$/).optional(),
    externalRef:z.string().max(160).nullable().optional()
  }).strict().parse(req.body);
  if(Object.keys(input).length===0){res.status(400).json({error:"Provide at least one transaction field to update"});return;}
  const id=routeParam(req,"id");
  const row=await prisma.$transaction(async tx=>{
    const existing=await tx.bankTransaction.findFirst({where:{id,organizationId:org(req)},include:{payments:true}});
    if(!existing)throw new Error("Transaction not found");
    if(existing.payments.length)throw new Error("Transactions with payment history are locked. Reverse allocations first; original statement data remains as an audit record.");
    const date=input.date??existing.date,description=input.description??existing.description;
    const amountValue=input.amount??Number(existing.amount),currency=input.currency??existing.currency;
    const externalRef=input.externalRef===undefined?existing.externalRef:input.externalRef;
    const nextFingerprint=fingerprint(date.toISOString().slice(0,10),description,String(amountValue),externalRef??"",currency);
    const updated=await tx.bankTransaction.update({
      where:{id:existing.id},
      data:{date,description,amount:new Prisma.Decimal(amountValue),currency,externalRef,fingerprint:nextFingerprint,status:"UNMATCHED"}
    });
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"UPDATE",entityType:"BankTransaction",entityId:updated.id,metadata:{fields:Object.keys(input)},ipAddress:req.ip}});
    return updated;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.json(row);
}));
app.post("/api/transactions/:id/ignore",auth,asyncRoute(async(req,res)=>{
  const id=routeParam(req,"id");
  const row=await prisma.$transaction(async tx=>{
    const transaction=await tx.bankTransaction.findFirst({where:{id,organizationId:org(req)},include:{payments:true}});
    if(!transaction)throw new Error("Transaction not found");
    if(transaction.payments.length)throw new Error("A transaction with payment history cannot be ignored");
    const updated=await tx.bankTransaction.update({where:{id},data:{status:"IGNORED"}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"UPDATE",entityType:"BankTransaction",entityId:id,metadata:{status:"IGNORED"},ipAddress:req.ip}});
    return updated;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.json(row);
}));
app.post("/api/transactions/:id/unignore",auth,asyncRoute(async(req,res)=>{
  const id=routeParam(req,"id");
  const row=await prisma.$transaction(async tx=>{
    const transaction=await tx.bankTransaction.findFirst({where:{id,organizationId:org(req)}});
    if(!transaction)throw new Error("Transaction not found");
    if(transaction.status!=="IGNORED")throw new Error("Transaction is not ignored");
    const updated=await tx.bankTransaction.update({where:{id},data:{status:"UNMATCHED"}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"UPDATE",entityType:"BankTransaction",entityId:id,metadata:{status:"UNMATCHED"},ipAddress:req.ip}});
    return updated;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.json(row);
}));
app.delete("/api/transactions/:id",auth,asyncRoute(async(req,res)=>{
  const id=routeParam(req,"id");
  await prisma.$transaction(async tx=>{
    const transaction=await tx.bankTransaction.findFirst({where:{id,organizationId:org(req)},include:{payments:true}});
    if(!transaction)throw new Error("Transaction not found");
    if(transaction.payments.length)throw new Error("A transaction with payment history cannot be deleted. Reversed and applied allocations are retained for audit.");
    await tx.bankTransaction.delete({where:{id}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"DELETE",entityType:"BankTransaction",entityId:id,ipAddress:req.ip}});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.status(204).end();
}));
app.post("/api/import/invoices",auth,asyncRoute(async(req,res)=>{
  const csv=z.object({csv:z.string().min(1).max(5_000_000)}).parse(req.body).csv;
  const records=parse(csv,{columns:true,skip_empty_lines:true,bom:true,trim:true,relax_column_count:false}) as Record<string,string>[];
  if(records.length>10000){res.status(413).json({error:"CSV exceeds 10,000 rows"});return;}
  const workspace=await prisma.organization.findUnique({where:{id:org(req)},select:{baseCurrency:true}});
  if(!workspace)throw new Error("Workspace not found");
  const created:string[]=[],duplicates:number[]=[],rejected:{row:number;reason:string}[]=[];
  for(let index=0;index<records.length;index++){
    const row=records[index]!;
    const get=(...names:string[])=>{
      const key=Object.keys(row).find(k=>names.includes(k.toLowerCase().replace(/[ _-]/g,"")));
      return key?csvCell(row[key]):"";
    };
    const number=get("number","invoicenumber","invoice","id");
    const customerName=get("customer","client","customername","clientname","name");
    const rawTotal=get("total","amount","invoiceamount").replace(/[$,]/g,"");
    const total=Number(rawTotal);
    const issueRaw=get("issuedate","date","created");
    const dueRaw=get("duedate","due");
    const notes=get("notes");
    const description=get("description","item","service")||notes||"Imported invoice line";
    const email=get("email"),phone=get("phone");
    const quantityRaw=get("quantity","qty"),priceRaw=get("unitprice","price","rate");
    const quantity=quantityRaw?Number(quantityRaw):1;
    const unitPrice=priceRaw?Number(priceRaw):total;
    const rawLineItems=get("lineitems","items","lines");
    const paidRaw=get("paid","amountpaid","payments");
    const paidAmount=paidRaw?Number(paidRaw.replace(/[$,]/g,"")):0;
    const sourceStatus=(get("status")||"").toUpperCase();
    const currency=(get("currency")||workspace.baseCurrency||"USD").toUpperCase();
    const issueDate=issueRaw?new Date(issueRaw):new Date();
    const dueDate=dueRaw?new Date(dueRaw):null;
    let importedItems:{description:string;quantity:number;unitPrice:number;lineTotal:number}[]=[];
    let lineError:string|null=null;
    if(rawLineItems){
      try{
        const decoded=JSON.parse(rawLineItems);
        const parsedItems=z.array(lineItemInput).min(1).max(100).safeParse(decoded);
        if(!parsedItems.success)lineError="Exported line_items JSON is invalid";
        else importedItems=parsedItems.data.map(item=>({
          description:item.description,quantity:item.quantity,unitPrice:item.unitPrice,
          lineTotal:Math.round(item.quantity*item.unitPrice*100)/100
        }));
      }catch{lineError="Exported line_items JSON is malformed";}
    }else{
      importedItems=[{description,quantity,unitPrice,lineTotal:Math.round(quantity*unitPrice*100)/100}];
    }
    const calculatedTotal=importedItems.reduce((sum,item)=>sum+item.lineTotal,0);
    if(!number||number.length>80||!customerName||customerName.length>160||
       !Number.isFinite(total)||total<=0||total>999999999999||
       Math.abs(total*100-Math.round(total*100))>0.0000001||
       !Number.isFinite(paidAmount)||paidAmount<0||
       (paidAmount>0.005)||
       !["","DRAFT","SENT","OVERDUE","VOID","PARTIAL","PAID"].includes(sourceStatus)||
       ((sourceStatus==="PARTIAL"||sourceStatus==="PAID")&&paidAmount<=0.005)||
       !Number.isFinite(issueDate.getTime())||(dueDate&&!Number.isFinite(dueDate.getTime()))||
       !/^[A-Z]{3}$/.test(currency)||notes.length>4000||
       !Number.isFinite(calculatedTotal)||calculatedTotal<=0||
       Math.abs(calculatedTotal-total)>0.005||
       !Number.isFinite(quantity)||quantity<=0||quantity>1000000||
       Math.abs(quantity*1000-Math.round(quantity*1000))>0.0000001||
       !Number.isFinite(unitPrice)||unitPrice<=0||unitPrice>999999999999||
       Math.abs(unitPrice*100-Math.round(unitPrice*100))>0.0000001||
       (email!==""&&!z.string().email().safeParse(email).success)||
       lineError){
      const reason=lineError||
        ((paidAmount>0.005||sourceStatus==="PARTIAL"||sourceStatus==="PAID")?"CSV contains paid amounts/status but no payment allocation history; use the JSON workspace backup instead":
        (Math.abs(calculatedTotal-total)>0.005?"Invoice line items do not equal the invoice total":
        "Missing or invalid invoice number, customer, date, currency, amount, quantity, price or email"));
      rejected.push({row:index+2,reason});
      continue;
    }
    try{
      const invoice=await prisma.$transaction(async tx=>{
        let customer=await tx.customer.findFirst({where:{organizationId:org(req),name:{equals:customerName,mode:"insensitive"}}});
        if(!customer)customer=await tx.customer.create({data:{organizationId:org(req),name:customerName,email:email||null,phone:phone||null}});
        return tx.invoice.create({data:{
          organizationId:org(req),customerId:customer.id,number,issueDate,dueDate,
          currency,total:new Prisma.Decimal(total),notes:notes||null,status:sourceStatus==="DRAFT"?"DRAFT":sourceStatus==="VOID"?"VOID":"SENT",
          lineItems:{create:importedItems.map(item=>({
            description:item.description,quantity:new Prisma.Decimal(item.quantity),
            unitPrice:new Prisma.Decimal(item.unitPrice),lineTotal:new Prisma.Decimal(item.lineTotal)
          }))}
        }});
      });
      created.push(invoice.id);
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==="P2002")duplicates.push(index+2);
      else throw error;
    }
  }
  await audit(req,"IMPORT","Invoice",undefined,{created:created.length,duplicates:duplicates.length,rejected:rejected.length});
  res.status(201).json({created:created.length,duplicates,rejected});
}));
app.post("/api/import/transactions", auth, asyncRoute(async (req, res) => {
  const raw = z.object({ csv: z.string().min(1).max(5_000_000) }).parse(req.body).csv;
  const records = parse(raw, { columns: true, skip_empty_lines: true, bom: true, trim: true, relax_column_count: false }) as Record<string,string>[];
  if (records.length > 10000) { res.status(413).json({ error: "CSV exceeds 10,000 rows" }); return; }
  const created: string[] = [], duplicates: number[] = [], rejected: {row:number;reason:string}[] = [];
  for (let i=0;i<records.length;i++) {
    const r=records[i]!;
    const get=(...keys:string[])=>{const key=Object.keys(r).find(k=>keys.includes(k.toLowerCase().replace(/[ _-]/g,"")));return key ? csvCell(r[key]) : "";};
    const date=get("date","transactiondate"), description=get("description","details","memo","narrative","payee"), rawAmount=get("amount","value","credit","deposit").replace(/[$,]/g,""), ref=get("reference","ref","transactionid"), currency=(get("currency")||"USD").toUpperCase();
    const n=Number(rawAmount), d=new Date(date);
    if (!date || !Number.isFinite(d.getTime()) || !description || !Number.isFinite(n) || n===0 || Math.abs(n*100-Math.round(n*100))>0.0000001 || !/^[A-Z]{3}$/.test(currency)) { rejected.push({row:i+2,reason:"Invalid date, description, amount or ISO currency"}); continue; }
    const fp=fingerprint(d.toISOString().slice(0,10),description,String(n),ref,currency);
    try {
      const row=await prisma.bankTransaction.create({data:{organizationId:org(req),fingerprint:fp,date:d,description,amount:new Prisma.Decimal(n),externalRef:ref||null,currency,rawData:{source:"CSV_IMPORT",sourceRow:i+2}}});
      created.push(row.id);
    } catch(e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code==="P2002") duplicates.push(i+2); else throw e; }
  }
  await audit(req,"IMPORT","BankTransaction",undefined,{created:created.length,duplicates:duplicates.length,rejected:rejected.length});
  res.status(201).json({created:created.length,duplicates,rejected});
}));
app.post("/api/payments/:paymentId/reverse",auth,adminOnly,asyncRoute(async(req,res)=>{
  const paymentId=routeParam(req,"paymentId");
  const input=z.object({reason:z.string().trim().min(10).max(1000)}).parse(req.body);
  const result=await prisma.$transaction(async tx=>{
    const payment=await tx.payment.findFirst({
      where:{id:paymentId,organizationId:org(req),reversedAt:null},
      include:{invoice:true,transaction:true}
    });
    if(!payment)throw new Error("Payment not found");
    await tx.payment.update({where:{id:payment.id},data:{
      reversedAt:new Date(),reversedById:actor(req),reversalReason:input.reason
    }});
    const invoiceSummary=await recalcInvoice(tx,org(req),payment.invoiceId);
    let transactionStatus:null|"UNMATCHED"|"PARTIALLY_MATCHED"|"MATCHED"=null;
    if(payment.transaction){
      const remaining=await tx.payment.findMany({where:{transactionId:payment.transaction.id,reversedAt:null}});
      const allocated=remaining.reduce((sum,item)=>sum+Number(item.amount),0);
      transactionStatus=allocated<=0?"UNMATCHED":allocated>=Number(payment.transaction.amount)-0.000001?"MATCHED":"PARTIALLY_MATCHED";
      await tx.bankTransaction.update({where:{id:payment.transaction.id},data:{status:transactionStatus}});
    }
    await tx.auditLog.create({data:{
      organizationId:org(req),actorId:actor(req),action:"PAYMENT_REVERSED",
      entityType:"Payment",entityId:payment.id,
      metadata:{
        invoiceId:payment.invoiceId,transactionId:payment.transactionId,
        amount:Number(payment.amount),currency:payment.invoice.currency,
        originalPaidAt:payment.paidAt.toISOString(),reason:input.reason
      },
      ipAddress:req.ip
    }});
    return {reversedPaymentId:payment.id,invoice:invoiceSummary,transactionStatus};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.json({success:true,...result});
}));
app.post("/api/reconcile/:transactionId/:invoiceId", auth, asyncRoute(async (req,res) => {
  const x=z.object({amount,paidAt:z.coerce.date().optional(),note:z.string().max(1000).optional()}).parse(req.body);
  const result=await prisma.$transaction(async tx=>{
    const [t,i]=await Promise.all([
      tx.bankTransaction.findFirst({where:{id:routeParam(req,"transactionId"),organizationId:org(req)}}),
      tx.invoice.findFirst({where:{id:routeParam(req,"invoiceId"),organizationId:org(req)},include:{payments:true}})
    ]);
    if(!t||!i) throw new Error("Transaction or invoice not found");
    if(Number(t.amount)<=0) throw new Error("Only incoming positive transactions can be reconciled");
    if(t.currency!==i.currency) throw new Error("Transaction and invoice currencies do not match");
    if(t.status==="IGNORED") throw new Error("Ignored transactions must be restored before reconciliation");
    if(i.status==="VOID") throw new Error("Invoice unavailable");
    const already=(await tx.payment.findMany({where:{transactionId:t.id,reversedAt:null}})).reduce((sum,p)=>sum+Number(p.amount),0);
    const paid=i.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
    if(x.amount>Number(t.amount)-already+0.000001) throw new Error("Payment exceeds remaining transaction amount");
    if(x.amount>Number(i.total)-paid+0.000001) throw new Error("Payment exceeds invoice balance");
    const p=await tx.payment.create({data:{organizationId:org(req),invoiceId:i.id,transactionId:t.id,amount:new Prisma.Decimal(x.amount),paidAt:x.paidAt??t.date,note:x.note}});
    const summary=await recalcInvoice(tx,org(req),i.id);
    const txPaid=already+x.amount;
    await tx.bankTransaction.update({where:{id:t.id},data:{status:txPaid>=Number(t.amount)?"MATCHED":"PARTIALLY_MATCHED"}});
    await tx.auditLog.create({data:{organizationId:org(req),actorId:actor(req),action:"PAYMENT_APPLIED",entityType:"Payment",entityId:p.id,metadata:{transactionId:t.id,invoiceId:i.id,amount:x.amount},ipAddress:req.ip}});
    return {payment:p,invoice:summary,transactionStatus:txPaid>=Number(t.amount)?"MATCHED":"PARTIALLY_MATCHED"};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  res.status(201).json(result);
}));
app.get("/api/reports/summary",auth,asyncRoute(async(req,res)=>{
  const invoices=await prisma.invoice.findMany({
    where:{organizationId:org(req),status:{not:"VOID"}},
    include:{payments:{where:{reversedAt:null}}}
  });
  const today=new Date();
  today.setUTCHours(0,0,0,0);
  const groups=new Map<string,{
    currency:string;invoiceCount:number;invoiced:number;received:number;outstanding:number;
    overdue:number;overdueInvoiceCount:number;aging:{current:number;days1to30:number;days31to60:number;days61to90:number;over90:number}
  }>();
  for(const invoice of invoices){
    let group=groups.get(invoice.currency);
    if(!group){
      group={currency:invoice.currency,invoiceCount:0,invoiced:0,received:0,outstanding:0,overdue:0,overdueInvoiceCount:0,aging:{current:0,days1to30:0,days31to60:0,days61to90:0,over90:0}};
      groups.set(invoice.currency,group);
    }
    const paid=invoice.payments.filter(payment=>!payment.reversedAt).reduce((sum,payment)=>sum+Number(payment.amount),0);
    const outstanding=Math.max(0,Number(invoice.total)-paid);
    group.invoiceCount++;
    group.invoiced+=Number(invoice.total);
    group.received+=paid;
    group.outstanding+=outstanding;
    if(outstanding>0.005){
      let ageDays=0;
      if(invoice.dueDate){
        const due=new Date(invoice.dueDate);
        due.setUTCHours(0,0,0,0);
        ageDays=Math.floor((today.getTime()-due.getTime())/86400000);
      }
      if(ageDays<=0)group.aging.current+=outstanding;
      else if(ageDays<=30){group.aging.days1to30+=outstanding;group.overdueInvoiceCount++;}
      else if(ageDays<=60){group.aging.days31to60+=outstanding;group.overdueInvoiceCount++;}
      else if(ageDays<=90){group.aging.days61to90+=outstanding;group.overdueInvoiceCount++;}
      else{group.aging.over90+=outstanding;group.overdueInvoiceCount++;}
      if(ageDays>0)group.overdue+=outstanding;
    }
  }
  res.json({asOf:today.toISOString().slice(0,10),currencies:[...groups.values()].sort((a,b)=>a.currency.localeCompare(b.currency))});
}));
app.get("/api/export/invoices.csv",auth,asyncRoute(async(req,res)=>{
  const rows=await prisma.invoice.findMany({where:{organizationId:org(req)},include:{payments:true,customer:true,lineItems:true}});
  const esc=(v:unknown)=>{
    const raw=String(v??"");
    const safe=/^\s*[-+=@]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replace(/"/g,'""')+'"';
  };
  const csv=[["number","customer","issue_date","due_date","currency","total","paid","balance","status","line_items"].join(","),...rows.map(i=>[i.number,i.customer?.name,i.issueDate.toISOString(),i.dueDate?.toISOString(),i.currency,i.total,i.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0),Math.max(0,Number(i.total)-i.payments.filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0)),i.status,JSON.stringify(i.lineItems.map(line=>({description:line.description,quantity:String(line.quantity),unitPrice:String(line.unitPrice),lineTotal:String(line.lineTotal)})))].map(esc).join(","))].join("\r\n");
  await audit(req,"EXPORT","Invoice",undefined,{format:"csv"});res.type("text/csv").attachment("ledgerlens-invoices.csv").send(csv);
}));
app.get("/api/export/transactions.csv",auth,asyncRoute(async(req,res)=>{
  const rows=await prisma.bankTransaction.findMany({
    where:{organizationId:org(req)},
    include:{payments:true},
    orderBy:{date:"desc"}
  });
  const esc=(value:unknown)=>{
    const raw=String(value??"");
    const safe=/^\s*[-+=@]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replace(/"/g,'""')+'"';
  };
  const csv=[
    ["date","description","amount","currency","reference","status","allocated","remaining"].join(","),
    ...rows.map(transaction=>{
      const allocated=transaction.payments.filter(payment=>!payment.reversedAt).reduce((sum,payment)=>sum+Number(payment.amount),0);
      return [
        transaction.date.toISOString(),transaction.description,transaction.amount,transaction.currency,
        transaction.externalRef,transaction.status,allocated,Math.max(0,Number(transaction.amount)-allocated)
      ].map(esc).join(",");
    })
  ].join("\r\n");
  await audit(req,"EXPORT","BankTransaction",undefined,{format:"csv"});
  res.type("text/csv").attachment("ledgerlens-transactions.csv").send(csv);
}));
app.get("/api/backup",auth,adminOnly,asyncRoute(async(req,res)=>{
  const organizationId=org(req);
  const [workspace,customers,invoices,transactions,payments]=await Promise.all([
    prisma.organization.findUnique({where:{id:organizationId}}),
    prisma.customer.findMany({where:{organizationId}}),
    prisma.invoice.findMany({where:{organizationId},include:{lineItems:true}}),
    prisma.bankTransaction.findMany({where:{organizationId}}),
    prisma.payment.findMany({where:{organizationId}})
  ]);
  await audit(req,"EXPORT","Backup",undefined,{format:"json"});
  res.json({format:"ledgerlens-backup-v1",createdAt:new Date().toISOString(),workspace,customers,invoices,transactions,payments});
}));
app.post("/api/backup/restore",auth,adminOnly,asyncRoute(async(req,res)=>{
  const item=z.object({
    id:z.string().min(1),name:z.string().min(1).max(160),email:z.string().email().nullable().optional(),
    phone:z.string().nullable().optional(),notes:z.string().nullable().optional()
  });
  const backup=z.object({
    format:z.literal("ledgerlens-backup-v1"),
    customers:z.array(item).max(10000),
    invoices:z.array(z.object({
      id:z.string().min(1),customerId:z.string().nullable().optional(),number:z.string().min(1).max(80),
      issueDate:z.coerce.date(),dueDate:z.coerce.date().nullable().optional(),currency:z.string().regex(/^[A-Z]{3}$/),
      total:z.coerce.number().finite().positive().max(999999999999),notes:z.string().nullable().optional(),status:z.enum(["DRAFT","SENT","PARTIAL","PAID","OVERDUE","VOID"]),
      lineItems:z.array(z.object({id:z.string().optional(),description:z.string().min(1).max(250),quantity:z.coerce.number().positive().max(1000000),unitPrice:z.coerce.number().positive().max(999999999999),lineTotal:z.coerce.number().positive().max(999999999999)})).max(100).optional()
    } )).max(10000),
    transactions:z.array(z.object({
      id:z.string().min(1),fingerprint:z.string().min(1),externalRef:z.string().nullable().optional(),
      date:z.coerce.date(),description:z.string().min(1),amount:z.coerce.number().finite().refine(v=>v!==0&&Math.abs(v*100-Math.round(v*100))<0.0000001),
      currency:z.string().regex(/^[A-Z]{3}$/),rawData:z.unknown().nullable().optional()
    } )).max(10000),
    payments:z.array(z.object({
      id:z.string().min(1),invoiceId:z.string().min(1),transactionId:z.string().nullable().optional(),
      amount:z.coerce.number().positive().finite().refine(v=>Math.abs(v*100-Math.round(v*100))<0.0000001),paidAt:z.coerce.date(),note:z.string().nullable().optional(),
      reversedAt:z.coerce.date().nullable().optional(),reversedById:z.string().nullable().optional(),reversalReason:z.string().max(1000).nullable().optional()
    })).max(100000)
  }).parse(req.body);
  const customerIds=new Set(backup.customers.map(x=>x.id)), invoiceIds=new Set(backup.invoices.map(x=>x.id)), transactionIds=new Set(backup.transactions.map(x=>x.id));
  if(customerIds.size!==backup.customers.length||invoiceIds.size!==backup.invoices.length||transactionIds.size!==backup.transactions.length) throw new Error("Backup contains duplicate record IDs");
  for(const i of backup.invoices){
    if(i.customerId && !customerIds.has(i.customerId)) throw new Error("Backup invoice references an unknown customer");
    const rows=i.lineItems??[];
    for(const item of rows){
      const expected=Math.round(Number(item.quantity)*Number(item.unitPrice)*100)/100;
      if(!Number.isFinite(expected)||expected<=0||Math.abs(expected-Number(item.lineTotal))>0.005)throw new Error("Backup invoice line item total is invalid");
    }
    if(rows.length&&Math.abs(rows.reduce((sum,item)=>sum+Number(item.lineTotal),0)-Number(i.total))>0.005)throw new Error("Backup invoice line items do not equal the invoice total");
  }
  for(const p of backup.payments) if(!invoiceIds.has(p.invoiceId)||(p.transactionId&&!transactionIds.has(p.transactionId))) throw new Error("Backup payment references an unknown record");
  const invoiceTotals=new Map<string,number>(backup.invoices.map(i=>[i.id,Number(i.total)] as const));
  const transactionTotals=new Map<string,number>(backup.transactions.map(t=>[t.id,Number(t.amount)] as const));
  const paidTotals=new Map<string,number>(),matchedTotals=new Map<string,number>();
  const invoicesById=new Map<string,typeof backup.invoices[number]>(backup.invoices.map(i=>[i.id,i] as const));
  const transactionsById=new Map<string,typeof backup.transactions[number]>(backup.transactions.map(t=>[t.id,t] as const));
  for(const p of backup.payments){
    const value=Number(p.amount);
    if(!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>0.0000001)throw new Error("Backup contains an invalid payment amount");
    if(!p.reversedAt)paidTotals.set(p.invoiceId,(paidTotals.get(p.invoiceId)||0)+value);
    if(p.transactionId){
      const transaction=transactionsById.get(p.transactionId)!,invoice=invoicesById.get(p.invoiceId)!;
      if(Number(transaction.amount)<=0||transaction.currency!==invoice.currency)throw new Error("Backup has an invalid transaction/payment currency link");
      if(!p.reversedAt)matchedTotals.set(p.transactionId,(matchedTotals.get(p.transactionId)||0)+value);
    }
  }
  for(const [id,total] of paidTotals)if(total>(invoiceTotals.get(id)??0)+0.000001)throw new Error("Backup payments exceed an invoice total");
  for(const [id,total] of matchedTotals)if(total>(transactionTotals.get(id)??0)+0.000001)throw new Error("Backup payments exceed a bank transaction amount");
  const result=await prisma.$transaction(async tx=>{
    const organizationId=org(req);
    await tx.payment.deleteMany({where:{organizationId}});
    await tx.invoice.deleteMany({where:{organizationId}});
    await tx.bankTransaction.deleteMany({where:{organizationId}});
    await tx.customer.deleteMany({where:{organizationId}});
    const customersMap=new Map<string,string>(), invoicesMap=new Map<string,string>(), transactionsMap=new Map<string,string>();
    for(const c of backup.customers){const row=await tx.customer.create({data:{organizationId,name:c.name,email:c.email??null,phone:c.phone??null,notes:c.notes??null}});customersMap.set(c.id,row.id);}
    for(const t of backup.transactions){const row=await tx.bankTransaction.create({data:{organizationId,fingerprint:t.fingerprint,externalRef:t.externalRef??null,date:t.date,description:t.description,amount:new Prisma.Decimal(t.amount),currency:t.currency,rawData:t.rawData as Prisma.InputJsonValue??Prisma.JsonNull}});transactionsMap.set(t.id,row.id);}
    for(const i of backup.invoices){
      const rows=i.lineItems??[];
      const row=await tx.invoice.create({data:{organizationId,customerId:i.customerId?customersMap.get(i.customerId):null,number:i.number,issueDate:i.issueDate,dueDate:i.dueDate??null,currency:i.currency,total:new Prisma.Decimal(i.total),notes:i.notes??null,status:i.status,lineItems:{create:rows.map(item=>({description:item.description,quantity:new Prisma.Decimal(item.quantity),unitPrice:new Prisma.Decimal(item.unitPrice),lineTotal:new Prisma.Decimal(item.lineTotal)}))}}});
      invoicesMap.set(i.id,row.id);
    }
    for(const p of backup.payments){await tx.payment.create({data:{
      organizationId,invoiceId:invoicesMap.get(p.invoiceId)!,transactionId:p.transactionId?transactionsMap.get(p.transactionId):null,
      amount:new Prisma.Decimal(p.amount),paidAt:p.paidAt,note:p.note??null,
      reversedAt:p.reversedAt??null,reversedById:p.reversedById??null,reversalReason:p.reversalReason??null
    }});}
    for(const i of backup.invoices) await recalcInvoice(tx,organizationId,invoicesMap.get(i.id)!);
    for(const t of backup.transactions){const total=backup.payments.filter(p=>p.transactionId===t.id&&!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);await tx.bankTransaction.update({where:{id:transactionsMap.get(t.id)!},data:{status:total<=0?"UNMATCHED":total>=Number(t.amount)-0.000001?"MATCHED":"PARTIALLY_MATCHED"}});}
    return {customers:customersMap.size,invoices:invoicesMap.size,transactions:transactionsMap.size,payments:backup.payments.length};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000,maxWait:10000});
  await audit(req,"BACKUP_RESTORED","Workspace",org(req),result as Prisma.InputJsonValue);
  res.json({restored:true,...result});
}));
app.get("/api/audit",auth,adminOnly,asyncRoute(async(req,res)=>{
  const rows=await prisma.auditLog.findMany({where:{organizationId:org(req)},orderBy:{createdAt:"desc"},take:200,include:{actor:{select:{name:true,email:true}}}});
  res.json(rows);
}));
app.use((err:unknown,_req:Request,res:Response,_next:NextFunction)=>{
  if(err instanceof z.ZodError){res.status(400).json({error:"Validation failed",details:err.issues.map(i=>({path:i.path,message:i.message}))});return;}
  if(err && typeof err==="object" && "type" in err && (err as {type?:string}).type==="entity.too.large"){res.status(413).json({error:"Request body exceeds the allowed size"});return;}
  if(err instanceof Error && err.name==="CsvError"){res.status(400).json({error:"Invalid CSV format",details:err.message});return;}
  if(err instanceof Prisma.PrismaClientKnownRequestError&&err.code==="P2002"){res.status(409).json({error:"A record with this unique value already exists"});return;}
  if(err instanceof Prisma.PrismaClientKnownRequestError&&err.code==="P2003"){res.status(409).json({error:"This record is still referenced and cannot be removed"});return;}
  if(err instanceof Prisma.PrismaClientKnownRequestError&&err.code==="P2025"){res.status(404).json({error:"Record not found"});return;}
  if(err instanceof Prisma.PrismaClientKnownRequestError&&err.code==="P2034"){res.status(409).json({error:"A concurrent financial update occurred. Refresh and retry."});return;}
  const message=err instanceof Error?err.message:"Unexpected server error";
  if(["Invoice not found","Payment not found","Transaction or invoice not found","Transaction not found in this workspace","Transaction not found","Workspace not found","Invitation not found or expired","Pending invitation not found"].includes(message)){
    res.status(404).json({error:message});return;
  }
  if(message==="Invitation has already been accepted"||message==="An active invitation already exists for this email"){res.status(409).json({error:message});return;}
  if(message==="Account is disabled"){res.status(403).json({error:message});return;}
  if(message==="Existing account password is invalid"){res.status(401).json({error:"Invalid email or password"});return;}
  if(message==="Your name is required to create an account"){res.status(400).json({error:message});return;}
  if(message==="Transaction is not ignored"||message==="A transaction with payment history cannot be ignored"||message.startsWith("Transactions with payment history")||message.startsWith("A transaction with payment history cannot be deleted")){res.status(409).json({error:message});return;}
  if(message==="Invoice total cannot be reduced below recorded payments"||message==="Invoice total must equal its line items; update the line items and total together"||message==="Invoice currency cannot change after payments are recorded"||message==="A voided invoice cannot be reactivated"||message==="Voided invoices are locked; delete only if no payments remain"||message==="Reverse all recorded payments before voiding this invoice"){res.status(409).json({error:message});return;}
  const safe=["Invoice unavailable","Transaction or invoice not found","Ignored transactions must be restored before applying payments","Ignored transactions must be restored before reconciliation","Only incoming positive transactions can be reconciled","Payment exceeds remaining transaction amount","Payment exceeds invoice balance","Payment exceeds the outstanding balance","Transaction not found in this workspace","Transaction and invoice currencies do not match","Only incoming transactions can be linked to invoice payments"].includes(message)||/^(Backup|Invoice|Payment|Transaction)/.test(message);
  res.status(safe?400:500).json({error:safe?message:"Internal server error"});
});
const port=Number(process.env.PORT??3000);
const server=app.listen(port,"0.0.0.0",()=>process.stdout.write(`LedgerLens API listening on ${port}\n`));
const shutdown=async()=>{server.close();await prisma.$disconnect();await pool.end();process.exit(0);};
process.on("SIGTERM",()=>void shutdown());process.on("SIGINT",()=>void shutdown());
