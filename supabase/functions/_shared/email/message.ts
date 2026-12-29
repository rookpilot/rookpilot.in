// supabase/functions/_shared/email/message.ts
// What every function email is made of. No imports and no Deno, so templates can be tested by the app.

export type EmailMessage = { subject: string; html: string; text: string };
