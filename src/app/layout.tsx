import type { Metadata } from 'next'
import ToastProvider from '@/components/Toast'
import ConfirmProvider from '@/components/ConfirmDialog'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL('https://app.example.com'),
  title: 'Rock & Roll Schedule',
  description: 'Venue staffing scheduler',
  icons: {
    icon: [
      { url: '/favicon.png', type: 'image/png' },
    ],
    shortcut: '/favicon.png',
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'Rock & Roll Schedule',
    description: 'Venue staffing scheduler',
    url: 'https://app.example.com',
    siteName: 'Rock & Roll Schedule',
    images: [
      {
        url: '/favicon.png',
        width: 500,
        height: 500,
        alt: 'Rock & Roll Schedule logo',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Rock & Roll Schedule',
    description: 'Venue staffing scheduler',
    images: ['/favicon.png'],
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
      </body>
    </html>
  )
}
