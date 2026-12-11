# Semester Calendar Builder

Live at [semesterbuild.jonathanrreed.com](https://semesterbuild.jonathanrreed.com/).

Build a weekly schedule of classes, study blocks, exams, and deadlines. Review conflicts, import course information, then export calendar events, a schedule image, or a backup.

![The week grid with the example semester loaded](docs/week-grid.webp)

Schedule data is stored in the current browser. Export a JSON backup before clearing browser data or replacing a semester.

## Build a semester

Choose `Load example` to try the weekly calendar, or start with your own schedule. Set the start and end under `Set semester dates` before exporting recurring classes.

Choose `Add event` for one class or `Paste classes` for several. Once you have a schedule, use `Manage data` to paste more classes or import a file. On a phone, tap a day to see its agenda.

Smart Paste accepts text from a registrar, Banner, Workday, or a syllabus. Review and correct the detected courses before importing; nothing is added silently. Lines it could not read are listed under the preview, and a ticked row needs days and a start and end time before it can be imported. Bulk Format accepts one course per line:

```text
CS 101 | Intro to Programming | MWF | 09:30-10:45 | Hall 201 | Dr. Smith
MATH 151 | Calculus I | Mon,Wed,Fri | 11:00-11:50 | SCI 120
Study | Library focus | Tue,Thu | 18:00-20:00
```

Day shorthands include `MWF`, `TR`, `TTh`, and `Mon,Wed`. Unparsed lines are reported. Multi-day classes link into one recurring course. One import takes up to 200 rows; the rest stay in the box for the next import. Quick Add provides a structured single-course form.

## Export and restore

`Add to calendar (.ics)` shows a review of recurring classes, semester bounds, breaks, exams, deadlines, and asynchronous-course notes. Times use floating local time. Check the destination calendar's dates and times after import, especially when moving between time zones.

CSV preserves recurrence information for re-import. JSON stores a complete backup that can be restored through `Manage data`; a file that isn't a backup is refused and changes nothing, and the restore says how many items it skipped. PNG exports an image; Text copies a formatted summary.

## Develop

Requires Bun 1.4.4+ (`packageManager` pins `bun@1.4.5`) and Node 20.9+ for the post-build script.

```bash
git clone https://github.com/JonathanRReed/Semester-calender-builder.git
cd Semester-calender-builder
bun install
bun run dev
```

Open `http://localhost:3000`.

```bash
bun run check
bun run build
bun run start
```

`check` runs oxlint, ESLint, TypeScript, and unit tests. Individual checks are `lint:oxc`, `lint`, `typecheck`, and `test` through `bun run`. `start` serves the static export after a build.

## Stack and deployment

Next.js 16 uses the App Router, static export, and React Compiler. The UI uses React 19, TypeScript, Tailwind CSS 4, Radix, and Sonner. The theme follows the system setting, with Rosé Pine Dawn for light and Rosé Pine Night for dark. Zod validates imports. Tests run with Bun.

Cloudflare Pages serves the static files. Security headers live in `public/_headers`. The link-preview card is `public/og/semester-calendar-card.png`, rendered from `scripts/social-card/card.html` by `scripts/render-social-card.mjs` (needs Playwright with Chromium).

Open an issue to discuss changes before a large contribution.

## License

[MIT](LICENSE).
