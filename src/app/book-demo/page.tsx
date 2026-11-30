'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import AppLogo from '@/components/AppLogo'
import styles from './book-demo.module.css'

const employeeCounts = ['1-10', '11-30', '31-50', '50+']
const schedulingMethods = ['Text threads', 'Google Sheets', 'Excel', 'Paper schedules', 'Staff emails', 'Scheduling software', 'Other']
const staffTypes = ['Sound Engineers', 'Bartenders', 'Barbacks', 'Door Staff', 'Security', 'Production', 'Managers', 'Other']
const baseStepCount = 8

export default function BookDemoPage() {
  const router = useRouter()
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastAutoAdvancedNameRef = useRef('')
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [venue, setVenue] = useState('')
  const [employeeCount, setEmployeeCount] = useState('')
  const [selectedSchedulingMethods, setSelectedSchedulingMethods] = useState<string[]>([])
  const [schedulingMethodOther, setSchedulingMethodOther] = useState('')
  const [selectedStaffTypes, setSelectedStaffTypes] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const needsOtherStep = selectedSchedulingMethods.includes('Other')
  const totalSteps = baseStepCount + (needsOtherStep ? 1 : 0)
  const progress = Math.round(((step + 1) / totalSteps) * 100)
  const venueStep = 2
  const phoneStep = 3
  const employeeStep = 4
  const methodStep = 5
  const otherStep = needsOtherStep ? 6 : -1
  const staffStep = needsOtherStep ? 7 : 6
  const notesStep = needsOtherStep ? 8 : 7
  const isFinalStep = step === totalSteps - 1

  useEffect(() => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current)
    }

    const trimmedName = name.trim()
    if (step !== 0 || !trimmedName || trimmedName === lastAutoAdvancedNameRef.current) {
      return
    }

    autoAdvanceTimerRef.current = setTimeout(() => {
      setError('')
      lastAutoAdvancedNameRef.current = trimmedName
      setStep(current => (current === 0 ? Math.min(current + 1, totalSteps - 1) : current))
    }, 600)

    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current)
      }
    }
  }, [name, step, totalSteps])

  function canContinue() {
    if (step === 0) return name.trim().length > 0
    if (step === 1) return email.trim().length > 0
    if (step === venueStep) return venue.trim().length > 0
    if (step === employeeStep) return employeeCount.length > 0
    if (step === methodStep) return selectedSchedulingMethods.length > 0
    if (step === otherStep) return schedulingMethodOther.trim().length > 0
    return true
  }

  function nextStep() {
    setError('')
    if (!canContinue()) {
      setError('Add the required detail to keep going.')
      return
    }
    setStep(current => Math.min(current + 1, totalSteps - 1))
  }

  function previousStep() {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current)
    }
    setError('')
    setStep(current => Math.max(current - 1, 0))
  }

  function autoAdvanceSingleChoice() {
    setError('')
    setStep(current => Math.min(current + 1, totalSteps - 1))
  }

  function toggleStaffType(value: string) {
    setSelectedStaffTypes(current =>
      current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value]
    )
  }

  function toggleSchedulingMethod(value: string) {
    setSelectedSchedulingMethods(current =>
      current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value]
    )
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isFinalStep) {
      nextStep()
      return
    }
    if (!canContinue()) {
      setError('Add the required detail to keep going.')
      return
    }
    setSubmitting(true)
    setError('')

    try {
      const res = await fetch('/api/demo-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          venue,
          employeeCount,
          schedulingMethod: selectedSchedulingMethods.join(', '),
          schedulingMethods: selectedSchedulingMethods,
          schedulingMethodOther,
          staffTypes: selectedStaffTypes,
          notes,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Please check the form and try again.')
        return
      }
      if (data.decision === 'instant_booking' && data.bookingUrl) {
        window.location.href = data.bookingUrl
        return
      }
      router.push('/book-demo/thanks')
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page}>
      <nav className={styles.nav}>
        <Link href="/" aria-label="Rock and Roll Schedule home">
          <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
        </Link>
        <Link href="/" className={styles.homeLink}>Return Home</Link>
      </nav>

      <div className={styles.shell}>
        <section className={styles.intro}>
          <span className={styles.eyebrow}>Book a demo</span>
          <h1>Tell us about your venue.</h1>
          <p>
            A focused one-minute intake so your demo starts with the parts that matter.
          </p>
          <p className={styles.timeNote}>About 45 seconds. No sales maze.</p>
          <div className={styles.signalLine} />
        </section>

        <section className={styles.card} aria-label="Demo qualification form">
          <div className={styles.cardTag}>45-second intake</div>
          <form className={styles.form} onSubmit={submit}>
            <div className={styles.progressHeader}>
              <span>Step {step + 1} of {totalSteps}</span>
              <span>{progress}%</span>
            </div>
            <div className={styles.progressTrack} aria-hidden="true">
              <div className={styles.progressFill} style={{ width: `${progress}%` }} />
            </div>

            <div className={styles.stepShell}>
              {step === 0 && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>First, who are we talking to?</span>
                  <h2>What is your name?</h2>
                  <p>So we know who to follow up with.</p>
                  <div className={styles.field}>
                    <label htmlFor="name">Full Name</label>
                    <input id="name" value={name} onChange={event => setName(event.target.value)} autoComplete="name" required autoFocus />
                  </div>
                </div>
              )}

              {step === 1 && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Best contact</span>
                  <h2>What email should we use?</h2>
                  <p>Use an inbox you check regularly. We will send the calendar or follow-up there.</p>
                  <div className={styles.field}>
                    <label htmlFor="email">Email Address</label>
                    <input id="email" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" required />
                  </div>
                </div>
              )}

              {step === venueStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Venue details</span>
                  <h2>What venue is this for?</h2>
                  <p>The name is enough. We use this to route the request and personalize the demo.</p>
                  <div className={styles.field}>
                    <label htmlFor="venue">Venue / Company Name</label>
                    <input id="venue" value={venue} onChange={event => setVenue(event.target.value)} autoComplete="organization" required />
                  </div>
                </div>
              )}

              {step === phoneStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Optional</span>
                  <h2>Want to add a phone number?</h2>
                  <p>Totally optional. It just helps if your demo needs a quick human touch.</p>
                  <div className={styles.field}>
                    <label htmlFor="phone">Phone Number</label>
                    <input id="phone" type="tel" value={phone} onChange={event => setPhone(event.target.value)} autoComplete="tel" />
                  </div>
                </div>
              )}

              {step === employeeStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Team size</span>
                  <h2>How many people do you schedule?</h2>
                  <p>This helps us route you to the right next step.</p>
                  <div className={`${styles.optionGrid} ${styles.employeeGrid}`}>
                    {employeeCounts.map(count => (
                      <label key={count} className={styles.option}>
                        <input
                          type="radio"
                          name="employeeCount"
                          value={count}
                          checked={employeeCount === count}
                          onChange={() => {
                            setEmployeeCount(count)
                            autoAdvanceSingleChoice()
                          }}
                          required
                        />
                        {count}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {step === methodStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Current setup</span>
                  <h2>How are shifts handled today?</h2>
                  <p>Select one or more. Most venues use a combination.</p>
                  <div className={`${styles.optionGrid} ${styles.methodGrid}`}>
                    {schedulingMethods.map(method => (
                      <label key={method} className={styles.option}>
                        <input
                          type="checkbox"
                          name="schedulingMethod"
                          value={method}
                          checked={selectedSchedulingMethods.includes(method)}
                          onChange={() => toggleSchedulingMethod(method)}
                        />
                        {method}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {step === otherStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Current setup</span>
                  <h2>What are you currently using?</h2>
                  <p>A quick name is enough.</p>
                  <div className={styles.field}>
                    <label htmlFor="otherMethod">Current tool or process</label>
                    <input id="otherMethod" value={schedulingMethodOther} onChange={event => setSchedulingMethodOther(event.target.value)} required />
                  </div>
                </div>
              )}

              {step === staffStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Staff roles</span>
                  <h2>Who do you schedule?</h2>
                  <p>Select any that fit. You can leave this blank if you would rather talk it through.</p>
                  <div className={styles.checkGrid}>
                    {staffTypes.map(type => (
                      <label key={type} className={styles.checkOption}>
                        <input
                          type="checkbox"
                          checked={selectedStaffTypes.includes(type)}
                          onChange={() => toggleStaffType(type)}
                        />
                        {type}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {step === notesStep && (
                <div className={styles.stepPanel}>
                  <span className={styles.stepKicker}>Last thing</span>
                  <h2>What should we help with?</h2>
                  <p>Optional. A sentence or two helps us make the demo useful from minute one.</p>
                  <div className={styles.field}>
                    <label htmlFor="notes">Optional Notes</label>
                    <textarea id="notes" value={notes} onChange={event => setNotes(event.target.value)} />
                  </div>
                </div>
              )}
            </div>

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.stepActions}>
              {step > 0 && (
                <button type="button" className={styles.backButton} onClick={previousStep} disabled={submitting}>
                  Back
                </button>
              )}
              {!isFinalStep ? (
                <button type="button" className={styles.submit} onClick={nextStep}>
                  Next
                </button>
              ) : (
                <button type="submit" className={styles.submit} disabled={submitting}>
                  {submitting ? 'Saving...' : 'Finish'}
                </button>
              )}
            </div>
            <p className={styles.privacy}>Tiny intake. Saved securely. Routed automatically.</p>
          </form>
        </section>
      </div>
    </main>
  )
}
