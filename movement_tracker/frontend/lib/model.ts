import { z } from "zod";
export const foodLogSchema = z.object({
  id: z.string().max(100), name: z.string().min(1).max(1000), kcal: z.number().min(0).max(15000),
  protein: z.number().min(0).max(1000), carbs: z.number().min(0).max(2000), fat: z.number().min(0).max(1500),
  fiber: z.number().min(0).max(300).default(0), source: z.string().max(1000).default("Manual estimate"),
  replaces: z.string().max(100).optional(),
});
const mealPlanSchema=z.object({id:z.string().max(100),time:z.string().max(100),title:z.string().max(200),ingredients:z.array(z.object({key:z.string().max(100),qty:z.number().min(0).max(30)})).max(30),prep:z.string().max(3000),kcal:z.number().min(0).max(15000),protein:z.number().min(0).max(1000),carbs:z.number().min(0).max(2000),fat:z.number().min(0).max(1500),fiber:z.number().min(0).max(300)});
const workoutPlanSchema=z.object({title:z.string().max(200),tag:z.string().max(100),duration:z.string().max(100),cardio:z.number().min(0).max(600),note:z.string().max(5000),exercises:z.array(z.object({id:z.string().max(100),name:z.string().max(200),sets:z.number().int().min(0).max(10),reps:z.string().max(100),rest:z.number().min(0).max(600),load:z.string().max(200),cue:z.string().max(1000)})).max(10)});
export const daySchema = z.object({
  planOverride:z.object({note:z.string().max(8000),meals:z.array(mealPlanSchema).max(10),workout:workoutPlanSchema}).optional(),
  completedTraining:z.object({title:z.string().max(200),items:z.array(z.object({name:z.string().max(200),detail:z.string().max(2000)})).max(15)}).optional(),
  journal: z.array(z.object({id:z.string().max(100),text:z.string().min(1).max(10000),time:z.string().max(80),walkingMinutes:z.number().min(0).max(600)})).max(100).default([]),
  updateDraft: z.string().max(10000).default(""),
  completedAt: z.record(z.string().max(80)).default({}),
  checks: z.record(z.boolean()).default({}), logs: z.array(foodLogSchema).max(100).default([]),
  mealIntakes: z.record(foodLogSchema).default({}),
  loads: z.record(z.string().max(100)).default({}), notes: z.string().max(10000).default(""),
  water: z.number().int().min(0).max(30).default(0),
  pain: z.number().min(0).max(10).default(0), energy: z.number().min(1).max(5).default(3),
  kneeMode: z.boolean().default(false), weight: z.string().max(20).default(""), waist: z.string().max(20).default(""),
  walkMinutes: z.number().min(0).max(600).default(0), sleep: z.string().max(10).default(""),
});
export const settingsSchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), calories: z.number().int().min(2300).max(3500),
  maintenance: z.number().int().min(2400).max(5000), age: z.number().int().min(18).max(90),
  sex: z.enum(["unspecified", "male", "female"]), activity: z.number().min(1.2).max(1.9),
  weight: z.number().min(100).max(400), height: z.number().min(48).max(90),
});
export const stateSchema = z.object({
  settings: settingsSchema,
  days: z.record(daySchema), shopping: z.record(z.boolean()),
}).superRefine((s, ctx) => {
  if (Object.keys(s.days).length > 400) ctx.addIssue({code:"custom",message:"Too many dates"});
  if (Object.keys(s.days).some(k => !/^\d{4}-\d{2}-\d{2}$/.test(k))) ctx.addIssue({code:"custom",message:"Invalid date"});
});
export type AppState = z.infer<typeof stateSchema>;
export type Day = z.infer<typeof daySchema>;
export type FoodLog = z.infer<typeof foodLogSchema>;
export type Macros = { kcal: number; protein: number; carbs: number; fat: number; fiber: number };
export function today() { return new Intl.DateTimeFormat("en-CA", {timeZone:"America/Vancouver", year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); }
export function dateAdd(date: string, n: number) { const d = new Date(date+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
export function dayIndex(start: string, date: string) { return Math.round((Date.parse(date+"T12:00:00Z")-Date.parse(start+"T12:00:00Z"))/86400000); }
export function blankDay(): Day { return daySchema.parse({}); }
export function initialState(): AppState { return {settings:{start:today(),calories:2600,maintenance:3000,age:26,sex:"unspecified",activity:1.55,weight:200,height:73},days:{},shopping:{}}; }
export function sum(items: Macros[]): Macros { return items.reduce((a,b)=>({kcal:a.kcal+b.kcal,protein:a.protein+b.protein,carbs:a.carbs+b.carbs,fat:a.fat+b.fat,fiber:a.fiber+b.fiber}),{kcal:0,protein:0,carbs:0,fat:0,fiber:0}); }
export function rounded(m: Macros): Macros { return Object.fromEntries(Object.entries(m).map(([k,v])=>[k,Math.round(v)])) as Macros; }
