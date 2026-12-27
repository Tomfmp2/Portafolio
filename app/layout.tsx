import type { Metadata, Viewport } from 'next'
import { Archivo, Rubik } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import { LanguageProvider } from '@/hooks/use-language'
import './globals.css'

// The quiet voice of the whole site. Its width axis also sets the condensed type of the departures board.
const text = Archivo({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-text',
})

// The name on the cover. Its outlines are what the balloons are made from.
const balloon = Rubik({
  subsets: ['latin'],
  weight: '900',
  variable: '--font-balloon',
})

const title = 'Tomás Medina, desarrollador full-stack'
const description =
  'Portafolio de Tomás Felipe Medina Prada, desarrollador full-stack en Bucaramanga: interfaz, API, base de datos y despliegue, con proyectos que se pueden usar aquí mismo.'

export const metadata: Metadata = {
  metadataBase: new URL('https://portafolio-alpha-nine-96.vercel.app'),
  title,
  description,
  authors: [{ name: 'Tomás Felipe Medina Prada' }],
  creator: 'Tomás Felipe Medina Prada',
  openGraph: {
    type: 'website',
    locale: 'es_CO',
    url: 'https://portafolio-alpha-nine-96.vercel.app',
    title,
    description,
    siteName: 'Tomás Medina',
  },
  twitter: { card: 'summary_large_image', title, description },
}

export const viewport: Viewport = {
  themeColor: '#ff5a1f',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className={`${text.variable} ${balloon.variable}`}>
      <body>
        <LanguageProvider>{children}</LanguageProvider>
        <Analytics />
      </body>
    </html>
  )
}
