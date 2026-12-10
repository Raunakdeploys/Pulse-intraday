I'm attaching `pulse-intraday-walkthrough.html`. It is a complete, self-contained HTML document with its own CSS and JavaScript. Add it to my existing project as one new standalone page. This is an additive change only.

## Strict rules

1. Do not modify, delete, rename or reformat any existing file. That includes `package.json`, lockfiles, config files (Vite, Next, Tailwind, tsconfig), layouts, global CSS, existing routes, components, env files and metadata.
2. Do not install or change any dependencies.
3. Do not convert the HTML to React or TSX. Do not split it, rewrite it, minify it, lint it or "improve" it. Copy the file contents exactly as attached.
4. Do not link to the new page from the home page, navigation or anywhere else. I will do that myself later.

## What to do

1. Detect which framework and static folder this project uses.
2. Create exactly one new file, `public/walkthrough.html`, containing the attached HTML unchanged. If this project serves static files from a different folder, use that folder instead. The page should then load at `/walkthrough.html`.
3. Only if this is a Next.js App Router project, you may also add one new file, `app/walkthrough/route.ts`. It should be a GET handler that reads `public/walkthrough.html` and returns it with `Content-Type: text/html; charset=utf-8`, so the page also loads at `/walkthrough`. For any other framework, skip this step and do not touch the router.

## Before you finish

- List every file you created. It must be one new file, or two in the Next.js case, and nothing else.
- Confirm that no existing file was changed.
- Open `/walkthrough.html` and confirm it loads, that scrolling drives the chart, and that the Buy, Sell and Run review buttons work.
- Confirm that my existing pages still look and behave the same.

If you cannot do this without touching an existing file, stop and tell me why instead of working around it.

## If the attachment doesn't come through

Tell me, and I'll paste the full HTML between `<<<HTML` and `HTML>>>` markers. Copy only what is between the markers into the new file, with no changes.
