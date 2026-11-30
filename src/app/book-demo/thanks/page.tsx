import Link from 'next/link'
import AppLogo from '@/components/AppLogo'
import styles from '../book-demo.module.css'

export default function BookDemoThanksPage() {
  return (
    <main className={styles.page}>
      <nav className={styles.nav}>
        <Link href="/" aria-label="Rock and Roll Schedule home">
          <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
        </Link>
        <Link href="/" className={styles.homeLink}>Return Home</Link>
      </nav>

      <section className={styles.thanksShell}>
        <div className={styles.thanksCard}>
          <span className={styles.thanksIcon}>✓</span>
          <span className={styles.eyebrow}>Request received</span>
          <h1>Thanks! We&apos;ve received your request.</h1>
          <p>
            Because your venue has a larger team, we&apos;d like to tailor the demo to your operation.
            A member of our team will reach out within one business day to schedule the best walkthrough for your venue.
          </p>
          <div className={styles.thanksActions}>
            <Link href="/" className={styles.primaryAction}>Return Home</Link>
            <a href="mailto:hello@example.com" className={styles.secondaryAction}>Email Us</a>
          </div>
        </div>
      </section>
    </main>
  )
}
