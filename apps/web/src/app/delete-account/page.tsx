import type { Metadata } from 'next';
import { Footer, Header } from '../marketing';

export const metadata: Metadata = {
  title: 'Request Account Deletion',
  description: 'Request deletion of your Smile Delivery account and personal information.',
  alternates: { canonical: '/delete-account' },
};

export default function DeleteAccountPage() {
  return (
    <div className="smile-site s-inner">
      <Header />
      <main>
        <article className="s-legal">
          <h1>Request Account Deletion</h1>
          <p>
            This page is for people with a Smile Delivery customer, vendor, or rider account who
            cannot submit a deletion request from the app.
          </p>

          <section>
            <h2>How to request deletion</h2>
            <p>
              Email{' '}
              <a href="mailto:hello@smile.delivery?subject=Smile%20account%20deletion%20request">
                hello@smile.delivery
              </a>{' '}
              from the email address linked to your Smile account. Include your name, the phone
              number linked to the account, and whether it is a customer, vendor, or rider
              account. Do not send your password, payment credentials, or identity documents.
              Smile may contact you to verify that you own the account before processing the
              request.
            </p>
            <p>
              If you can sign in to the app, you can also use the Delete account option in your
              account settings. A deletion request may be delayed while active vendor orders,
              rider deliveries, or pending withdrawals are resolved.
            </p>
          </section>

          <section>
            <h2>What deletion means</h2>
            <p>
              When a verified request can be processed, Smile removes or de-identifies profile
              information in its active systems, removes saved addresses and push-notification
              tokens, revokes active sessions, and closes or disables associated vendor or rider
              profiles. Some order, payment, wallet, safety, and audit records may be retained
              where needed for legal, accounting, fraud-prevention, or dispute purposes. For
              removal of vendor or rider photos and documents stored by Cloudinary, mention this
              in your email request. For details, read the{' '}
              <a href="/privacy">Smile Privacy Policy</a>.
            </p>
          </section>

          <section>
            <h2>Contact</h2>
            <p>
              Smile Technologies handles deletion requests. If you have questions, email{' '}
              <a href="mailto:hello@smile.delivery">hello@smile.delivery</a>.
            </p>
          </section>
        </article>
      </main>
      <Footer />
    </div>
  );
}
