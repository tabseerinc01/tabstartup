import type { Metadata } from 'next';
import { PublicHeader } from '@/components/public/header';
import { PublicFooter } from '@/components/public/footer';

export const metadata: Metadata = {
  title: 'Privacy Policy | TabStartup',
  description:
    'Learn how TabStartup collects, uses, protects and manages your personal information.',
};

const sections = [
  {
    title: '1. Introduction',
    content: [
      'TabStartup respects your privacy and is committed to protecting your personal information. This Privacy Policy explains how we collect, use, disclose, retain and protect information when you access our website, platform, events and related services.',
      'This policy applies to founders, aspiring entrepreneurs, investors, mentors, event organizers, visitors and other users of TabStartup.',
    ],
  },
  {
    title: '2. Information We Collect',
    content: [
      'We may collect your name, email address, phone number, location, profile photograph, professional background, business information and other information you voluntarily provide.',
      'We may also collect account activity, device information, browser information, IP addresses, security logs and information about your interactions with our services.',
    ],
  },
  {
    title: '3. How We Use Your Information',
    content: [
      'We use information to provide and improve our services, manage accounts, facilitate professional connections, support startup development, organize events and communicate with users.',
      'We may also use information for account security, fraud prevention, customer support, legal compliance and enforcement of our platform policies.',
    ],
  },
  {
    title: '4. Accounts and Professional Profiles',
    content: [
      'Information you choose to publish in your professional or startup profile may be visible to other users or the public, depending on the applicable platform features and visibility settings.',
      'Private account information is not automatically made public merely because you create an account.',
      'Information voluntarily shared with other users through professional interactions may be retained or used by those recipients.',
    ],
  },
  {
    title: '5. Account Verification',
    content: [
      'TabStartup uses email verification and collects phone numbers to support account integrity and security.',
      'Additional verification requirements may apply to particular services. Where additional identity verification is introduced, relevant information about collection, processing and retention will be provided before such information is collected.',
      'Verification codes and authentication credentials are not intended for public disclosure or advertising purposes.',
    ],
  },
  {
    title: '6. Startup, Investor and Mentor Interactions',
    content: [
      'Information submitted through startup profiles, funding requests, mentorship requests, professional connections and deal rooms may be processed to facilitate the requested services.',
      'Information may be shared with relevant participants according to the functionality and access permissions of the applicable service.',
      'Users should exercise appropriate care when sharing confidential business, financial or personal information with other participants.',
    ],
  },
  {
    title: '7. Events and Payments',
    content: [
      'When you register for an event, we may collect registration details, attendance information, ticket information and payment-related records.',
      'Payments may be facilitated through third-party payment providers, including TabEdge and bKash, where available.',
      'Payment providers may process information under their own privacy policies and applicable legal obligations.',
    ],
  },
  {
    title: '8. Cookies and Similar Technologies',
    content: [
      'TabStartup may use cookies, local storage and similar technologies to support authentication, security, platform functionality and user preferences.',
      'Essential technologies are necessary for the operation of our services.',
      'Optional marketing technologies are disabled by default and require your affirmative consent before activation.',
      'You may accept, reject or customize optional marketing preferences through our cookie consent interface. You may change your preferences through Cookie Settings.',
    ],
  },
  {
    title: '9. Advertising and Conversion Measurement',
    content: [
      'With your marketing consent, TabStartup may use advertising measurement technologies, including Meta Pixel and Meta Conversions API, to measure advertising performance and eligible website conversions.',
      'When enabled, these technologies may process permitted browser, device and interaction information, such as eligible public page visits and completed account registrations.',
      'We do not intend to send passwords, verification codes, government identification documents, biometric information, confidential financial information or private deal room content to advertising providers.',
      'Meta may process permitted information in accordance with its own privacy policies and applicable terms.',
      'You may withdraw marketing consent at any time. Withdrawal applies to future consent-dependent processing and does not automatically erase information previously processed.',
    ],
  },
  {
    title: '10. Third-Party Service Providers',
    content: [
      'We may use third-party providers for cloud hosting, authentication, database services, email delivery, payment processing, security and consent-based advertising measurement.',
      'These providers may process information as necessary to provide their respective services and fulfill applicable legal obligations.',
      'Relevant providers may include Google Firebase, Vercel, Resend, payment service providers and Meta when its advertising technologies are enabled.',
    ],
  },
  {
    title: '11. Information Sharing and Legal Disclosure',
    content: [
      'We may disclose information to authorized service providers, relevant platform participants and other parties where necessary to provide requested services.',
      'We may disclose information where required by applicable law, lawful government requests, court orders or legal proceedings, or where necessary to investigate fraud, protect security or enforce legal rights.',
      'We do not sell personal information for monetary compensation. Consent-based advertising disclosures may be subject to additional privacy rights under applicable laws.',
    ],
  },
  {
    title: '12. Data Security',
    content: [
      'We use technical and organizational measures designed to protect personal information against unauthorized access, misuse, alteration and disclosure.',
      'However, no electronic storage or transmission system can guarantee absolute security.',
      'Users are responsible for protecting their account credentials and reporting suspected unauthorized account activity.',
    ],
  },
  {
    title: '13. Data Retention',
    content: [
      'We retain personal information for as long as reasonably necessary to provide services, maintain account records, resolve disputes, prevent fraud and comply with applicable legal obligations.',
      'Retention periods may vary depending on the nature of the information, the purpose of processing and applicable legal requirements.',
    ],
  },
  {
    title: '14. Account Closure and Data Deletion',
    content: [
      'Users may contact TabStartup to request account closure or deletion of eligible personal information.',
      'Certain information may be retained after account closure where necessary for legal compliance, financial recordkeeping, fraud prevention, dispute resolution or the protection of legal rights.',
      'Account closure does not necessarily require immediate deletion of all associated records.',
    ],
  },
  {
    title: '15. Your Privacy Rights',
    content: [
      'Depending on applicable law, you may have rights to access, correct, delete or obtain a copy of your personal information, restrict or object to certain processing and withdraw consent.',
      'You may contact us to exercise applicable privacy rights. We may request reasonable verification of your identity before processing a request.',
    ],
  },
  {
    title: '16. International Data Transfers',
    content: [
      'TabStartup and its service providers may process information in countries other than your country of residence.',
      'Where applicable, we will take measures required by law to protect personal information transferred internationally.',
    ],
  },
  {
    title: '17. Children and Minors',
    content: [
      'TabStartup is designed for professional, entrepreneurial and business-related activities.',
      'Children should not provide personal information without appropriate authorization where required by applicable law.',
      'Please contact us if you believe personal information has been collected from a child in violation of applicable requirements.',
    ],
  },
  {
    title: '18. Changes to This Privacy Policy',
    content: [
      'We may update this Privacy Policy to reflect changes to our services, technologies, legal requirements or data processing practices.',
      'Updated versions will be published on this page. Where required, we will provide additional notice or request renewed consent.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />

      <main className="flex-1">
        <article className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:py-16">
          <header className="mb-10 border-b pb-6">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Privacy Policy
            </h1>

            <p className="mt-3 text-sm text-muted-foreground">
              TabStartup
            </p>
          </header>

          <div className="space-y-8">
            {sections.map((section) => (
              <section
                key={section.title}
                className="space-y-3"
              >
                <h2 className="text-xl font-semibold">
                  {section.title}
                </h2>

                {section.content.map((paragraph, index) => (
                  <p
                    key={index}
                    className="leading-relaxed text-muted-foreground"
                  >
                    {paragraph}
                  </p>
                ))}
              </section>
            ))}

            <section className="space-y-3">
              <h2 className="text-xl font-semibold">
                19. Contact Us
              </h2>

              <p className="leading-relaxed text-muted-foreground">
                For privacy-related questions, account
                closure requests or personal information
                requests, please contact TabStartup.
              </p>

              <p>
                Email:{' '}
                <a
                  href="mailto:support@tabstartup.com"
                  className="text-primary underline"
                >
                  support@tabstartup.com
                </a>
              </p>

              <p>
                Website:{' '}
                <a
                  href="https://tabstartup.com"
                  className="text-primary underline"
                >
                  tabstartup.com
                </a>
              </p>
            </section>
          </div>
        </article>
      </main>

      <PublicFooter />
    </div>
  );
}
