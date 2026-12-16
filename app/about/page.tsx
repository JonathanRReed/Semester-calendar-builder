import type { Metadata } from 'next'
import Link from 'next/link'
import { Footer } from '@/components/footer'
import { SOCIAL_CARD } from '@/lib/social-card'

export const metadata: Metadata = {
  title: 'Planner Details | Semester Calendar Builder',
  description: 'Plan classes, exams and work shifts in one weekly or semester calendar. The free planner saves your schedule in your browser.',
  alternates: {
    canonical: '/about/',
  },
  openGraph: {
    url: '/about/',
    title: 'Planner Details | Semester Calendar Builder',
    description: 'Plan classes, exams and work shifts in one weekly or semester calendar. The free planner saves your schedule in your browser.',
    images: [
      { ...SOCIAL_CARD },
    ],
  },
}

export default function AboutPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto max-w-3xl px-6 py-16 space-y-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">About</p>
        <h1 className="text-4xl font-bold tracking-tight">About Semester Calendar Builder</h1>
        <p className="text-sm text-muted-foreground">Updated December 15, 2026</p>
        <div className="space-y-4 text-base leading-7 text-muted-foreground">
          <p>
            I’m Jonathan R. Reed. I built Semester Calendar Builder to help students see how classes, labs and
            work shifts fit together before they register.
          </p>
          <p>
            Start with a blank week or load an example. Add class times, office hours and study blocks,
            then switch to the semester view to check exam dates and deadlines.
          </p>
          <p>
            The planner is free and saves your schedule in this browser without an account. Export an ICS file for your
            calendar, a CSV for a spreadsheet or a PNG to print. Save a JSON backup to restore the plan later.
          </p>
        </div>
        <nav className="flex flex-wrap gap-4 text-sm">
          <Link className="underline underline-offset-4" href="/">Open the planner</Link>
          <Link className="underline underline-offset-4" href="/contact/">Contact</Link>
          <Link className="underline underline-offset-4" href="/privacy/">Privacy</Link>
        </nav>
      </section>
      <Footer />
    </main>
  )
}
