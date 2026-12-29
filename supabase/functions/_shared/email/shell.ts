// supabase/functions/_shared/email/shell.ts
// The document every function email sits in: doctype, charset, a phone-width viewport, and dark
// styles for email apps that read prefers-color-scheme. Light by default; inline styles carry
// the light look, the classes below swap in the dark one.
// No imports and no Deno, so the app's tests can check it too (features/invites/email-shell.test.ts).

/** Class names the dark styles know: use them on the matching elements. */
export const EMAIL_CLASSES = {
  /** Small grey text. */
  muted: "muted",
  /** The main button. */
  button: "button",
  /** A link in normal text, like the plain copy of a button's link. */
  plainLink: "plain-link",
  /** A link in small grey text, like a footer's. */
  mutedLink: "muted-link",
  /** A shaded box, like a chore's notes. */
  note: "note",
} as const;

/** `content` is the HTML inside the page column, already escaped. */
export function emailDocument(content: string): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <style>
      @media (prefers-color-scheme: dark) {
        .page { background: #171717 !important; color: #f5f5f5 !important; }
        .muted { color: #a3a3a3 !important; }
        .button { background: #f5f5f5 !important; color: #171717 !important; }
        .plain-link { color: #f5f5f5 !important; }
        .muted-link { color: #a3a3a3 !important; }
        .note { background: #262626 !important; color: #f5f5f5 !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0">
    <div class="page" style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;background:#ffffff;color:#171717">
${content}
    </div>
  </body>
</html>`;
}
