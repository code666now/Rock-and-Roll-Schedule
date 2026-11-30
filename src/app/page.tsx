import Link from 'next/link'
import AppLogo from '@/components/AppLogo'
import styles from './landing.module.css'

export default function LandingPage() {
  return (
    <div className={styles.page}>
      <nav className={styles.nav}>
        <AppLogo className={styles.navLogo} imageClassName={styles.navLogoImage} priority />
        <div className={styles.navLinks}>
          <a href="#features">Features</a>
          <Link href="/book-demo" className={styles.navDemo}>Book Demo</Link>
          <Link href="/login" className={styles.navLogin}>Sign In</Link>
        </div>
      </nav>

      <section className={styles.hero}>
        <div className={styles.heroBg}>
          <img
            src="https://images.unsplash.com/photo-1516924962500-2b4b3b99ea02?w=1400&q=80"
            alt="guitarist"
          />
        </div>
        <div className={styles.heroOverlay} />
        <div className={styles.heroContent}>
          <div className={styles.heroEyebrow}>Venue Staffing. Automated.</div>
          <h1 className={styles.heroTitle}>
            <span className={styles.heroLine1}>ROCK &amp;</span>
            <span className={styles.heroLine2}>ROLL</span>
            <span className={styles.heroLine3}>SCHEDULE</span>
          </h1>
          <p className={styles.heroSub}>
            Built for the people who run the room.<br/>
            Assign your crew. Send the call. Done.
          </p>
          <div className={styles.heroCtas}>
            <Link href="/signup" className={styles.ctaPrimary}>Start Free Trial</Link>
            <Link href="/login" className={styles.ctaSecondary}>Sign In →</Link>
          </div>
        </div>
      </section>

      <div className={styles.marqueeWrap}>
        <div className={styles.marquee}>
          <span>Sound Engineers</span><span className={styles.dot}>✦</span>
          <span>Bar Staff</span><span className={styles.dot}>✦</span>
          <span>Door Staff</span><span className={styles.dot}>✦</span>
          <span>Security</span><span className={styles.dot}>✦</span>
          <span>Day-Of Reminders</span><span className={styles.dot}>✦</span>
          <span>Monthly Scheduling</span><span className={styles.dot}>✦</span>
          <span>Email Notifications</span><span className={styles.dot}>✦</span>
          <span>CSV Export</span><span className={styles.dot}>✦</span>
          <span>Sound Engineers</span><span className={styles.dot}>✦</span>
          <span>Bar Staff</span><span className={styles.dot}>✦</span>
          <span>Door Staff</span><span className={styles.dot}>✦</span>
          <span>Security</span><span className={styles.dot}>✦</span>
          <span>Day-Of Reminders</span><span className={styles.dot}>✦</span>
          <span>Monthly Scheduling</span><span className={styles.dot}>✦</span>
          <span>Email Notifications</span><span className={styles.dot}>✦</span>
          <span>CSV Export</span><span className={styles.dot}>✦</span>
        </div>
      </div>

      <section id="features" className={styles.features}>
        <div className={styles.featuresGrid}>
          <div className={styles.featureCard}>
            <div className={styles.featureNum}>01</div>
            <h3 className={styles.featureTitle}>Bulk Import</h3>
            <p className={styles.featureDesc}>Paste your entire month of events in one shot. Natural language. No formatting required.</p>
          </div>
          <div className={styles.featureCard}>
            <div className={styles.featureNum}>02</div>
            <h3 className={styles.featureTitle}>Assign &amp; Notify</h3>
            <p className={styles.featureDesc}>One click assigns your engineer. They get an email with everything they need to know.</p>
          </div>
          <div className={styles.featureCard}>
            <div className={styles.featureNum}>03</div>
            <h3 className={styles.featureTitle}>Day-Of Reminder</h3>
            <p className={styles.featureDesc}>3 hours before their shift, staff get an automatic reminder. No more no-shows.</p>
          </div>
          <div className={styles.featureCard}>
            <div className={styles.featureNum}>04</div>
            <h3 className={styles.featureTitle}>Export CSV</h3>
            <p className={styles.featureDesc}>Download your month as a CSV. Share with your team. Print it. Own your data.</p>
          </div>
        </div>
      </section>

      <section className={styles.statement}>
        <blockquote className={styles.quote}>
          &ldquo;Stop texting your sound engineer at midnight. Start running your venue like a business.&rdquo;
        </blockquote>
      </section>

      <section className={styles.howItWorks}>
        <h2 className={styles.sectionTitle}>How It Works</h2>
        <div className={styles.steps}>
          <div className={styles.step}>
            <div className={styles.stepNum}>I</div>
            <div className={styles.stepText}>
              <strong>Add your events</strong>
              <span>Paste the whole month at once or add one at a time.</span>
            </div>
          </div>
          <div className={styles.stepDivider}>—</div>
          <div className={styles.step}>
            <div className={styles.stepNum}>II</div>
            <div className={styles.stepText}>
              <strong>Add your staff</strong>
              <span>Name, email, role. That&apos;s it.</span>
            </div>
          </div>
          <div className={styles.stepDivider}>—</div>
          <div className={styles.step}>
            <div className={styles.stepNum}>III</div>
            <div className={styles.stepText}>
              <strong>Assign &amp; send</strong>
              <span>One click. They get the email. You&apos;re done.</span>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" className={styles.pricing}>
        <div className={styles.pricingHeader}>
          <div>
            <h2 className={styles.sectionTitle}>One Product. One Price.</h2>
            <p className={styles.pricingIntro}>
              Try the full platform free for 30 days. All features are included. After your trial, continue for $99/month.
            </p>
          </div>
          <Link href="/signup" className={styles.ctaSecondary}>Start trial →</Link>
        </div>

        <div className={styles.singlePlanGrid}>
          <article className={`${styles.planCard} ${styles.featuredPlan} ${styles.singlePlanCard}`}>
            <div className={styles.betaTag}>30-day free trial</div>
            <div className={styles.planTop}>
              <span className={styles.pricingLabel}>Full platform</span>
              <h3>Run your venue operations in one place</h3>
              <p>Every venue gets every feature during the trial. No tiers, no pricing maze, no guessing what is included.</p>
            </div>
            <div className={styles.planPrice}>
              <span>$99</span>
              <em>/month after trial</em>
            </div>
            <ul className={styles.pricingList}>
              <li>✓ 30-day free trial</li>
              <li>✓ Unlimited staff</li>
              <li>✓ Google Calendar import and change review</li>
              <li>✓ Bulk event import and monthly scheduling</li>
              <li>✓ Bulk assignment and staff notifications</li>
              <li>✓ Open shifts and availability requests</li>
              <li>✓ Event briefs, prep notes, and artist memory</li>
              <li>✓ Venue branding and operations defaults</li>
              <li>✓ Reminder emails, coverage requests, and CSV exports</li>
            </ul>
            <Link href="/signup" className={styles.ctaPrimary}>Start 30-Day Free Trial</Link>
          </article>
        </div>
      </section>

      <footer className={styles.footer}>
        <span className={styles.footerLogo}>
          <AppLogo className={styles.footerLogoMark} imageClassName={styles.footerLogoImage} alt="" />
          Rock &amp; Roll Schedule
        </span>
        <span className={styles.footerCopy}>© 2026 Silver Glider Entertainment Inc.</span>
        <Link href="/login" className={styles.footerLogin}>Venue Login →</Link>
      </footer>
    </div>
  )
}
