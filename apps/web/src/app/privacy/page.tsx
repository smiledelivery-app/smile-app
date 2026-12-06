import type { Metadata } from 'next';
import Link from 'next/link';
import { Footer, Header } from '../marketing';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Learn how Smile Delivery collects, uses, shares, and protects personal information.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="smile-site s-inner">
      <Header />
      <main>
        <article className="s-legal">
          <h1>Privacy Policy</h1>
          <p className="s-legal-date">Last updated: December 4, 2026</p>

          <p>
            Smile Technologies (“Smile”, “we”, “us”) operates the Smile Delivery customer app,
            Smile Operations vendor and rider app, and smiledelivery24.com. This policy explains
            how we collect, use, disclose, protect, retain, and delete personal information when
            you use those services.
          </p>

          <section>
            <h2>Information we collect</h2>
            <ul>
              <li>
                <strong>Account and authentication details:</strong> your name, email address,
                phone number, account role, phone-verification status, password hash, and sign-in
                session records.
              </li>
              <li>
                <strong>Orders and transactions:</strong> items and quantities ordered, prices,
                order and delivery status, delivery instructions, cancellation details, wallet
                balances and transactions, and payment or payout references.
              </li>
              <li>
                <strong>Addresses and location:</strong> addresses and coordinates you save or
                choose for delivery. If you choose to use your current location, the app requests
                foreground location access for that feature. Rider location is collected only
                while foreground location sharing is active for rider work; we do not request
                background location access.
              </li>
              <li>
                <strong>Vendor information:</strong> owner and business contact details, store
                address and location, opening hours, menus, product details, photos, and business
                registration information or documents you submit.
              </li>
              <li>
                <strong>Rider information:</strong> application and profile details, date of birth,
                identity information and documents (including NIN details where submitted),
                profile photo, vehicle and plate details, residential and guarantor details,
                service area, and payout account information.
              </li>
              <li>
                <strong>Messages and support:</strong> messages sent between a customer and an
                assigned rider during an active delivery, support requests, and communications
                with Smile.
              </li>
              <li>
                <strong>Device and service records:</strong> device platform and push-notification
                token, notification delivery and read status, sign-in sessions, and records used
                to secure, troubleshoot, and operate the service.
              </li>
            </ul>
          </section>

          <section>
            <h2>How we use information</h2>
            <p>
              We use information to create and secure accounts; verify phone numbers; display
              stores and products; receive and fulfil orders; coordinate pickup and delivery;
              provide order updates and support; review vendor and rider applications; process
              payments, wallets, or payouts where enabled; prevent misuse; maintain service
              records; and meet legal, accounting, and safety requirements.
            </p>
          </section>

          <section>
            <h2>How information is shared</h2>
            <p>
              We share information only as needed to provide Smile, protect the service, or comply
              with law:
            </p>
            <ul>
              <li>
                The vendor fulfilling an order receives the order details needed to prepare it.
                The assigned rider receives delivery and location details needed to complete the
                delivery. Customers and riders may receive each other’s relevant contact and order
                details while coordinating an active delivery.
              </li>
              <li>
                Google Maps services may receive addresses or coordinates to geocode addresses,
                show maps, or calculate routes.
              </li>
              <li>
                Paystack and relevant banking or payment providers process payment, wallet, or
                payout transactions where those features are enabled. Phone-verification messages
                are handled by Infobip.
              </li>
              <li>
                Cloudinary stores vendor and rider photos and rider application documents.
                Notification delivery may involve Expo and the device platform’s push service
                (Google or Apple). Hosting, database, and infrastructure providers process data
                for us to operate Smile.
              </li>
              <li>
                We may disclose information when required by law or when reasonably necessary to
                protect users, the public, our rights, or the service.
              </li>
            </ul>
            <p>
              Store and product listing details intended for customers may be publicly visible.
              We do not sell personal information or use it for third-party targeted advertising.
            </p>
          </section>

          <section>
            <h2>Payments</h2>
            <p>
              Payments are processed in Nigerian naira (NGN). For Paystack checkout, you enter your
              payment details in Paystack’s checkout; Paystack processes the payment and sends
              Smile a transaction reference and status. Smile verifies successful transactions
              with Paystack before confirming an order or adding funds to a wallet. Smile does not
              receive your full card number or security code through this checkout.
            </p>
            <p>
              You can add money to a Smile wallet through Paystack checkout or by transferring
              money to a dedicated account provided by Paystack. Wallet top-ups are credited after
              Paystack confirms receipt. Paying with a Smile wallet debits the available balance.
              Vendor earnings and rider delivery earnings are credited to their Smile wallets
              after delivery is completed. Eligible vendor and rider balances can be withdrawn to
              a verified bank account; Paystack processes those transfers.
            </p>
            <p>
              Smile stores transaction amounts, references, payment status, and related records to
              manage orders, wallets, refunds, reconciliation, security, and support. Paystack and
              relevant banks process payment and transfer information under their own privacy
              terms. Do not send payment credentials or passwords to Smile by email or support
              message.
            </p>
          </section>

          <section>
            <h2>Location and mapping</h2>
            <p>
              We use saved addresses and coordinates to calculate delivery availability, fees, and
              routes. Riders can share their location while using rider services so Smile can offer
              and coordinate deliveries. Rider location sharing is foreground-only and can be
              stopped by going offline or changing device permissions. Google-derived address
              coordinates are refreshed or removed after 30 days; the address you supplied remains
              available until you remove it or delete your account.
            </p>
          </section>

          <section>
            <h2>Retention and account deletion</h2>
            <p>
              We keep information while it is needed to provide Smile and for legitimate
              operational purposes. Retention depends on the type of record and whether it is
              needed for an active account, order, payment, dispute, safety investigation, fraud
              prevention, or legal or accounting obligation. Google-derived coordinates are
              refreshed or removed after 30 days.
            </p>
            <p>
              You can request account deletion in the app or, if you cannot access the app, through
              our <Link href="/delete-account">account deletion page</Link>. Once a request is
              verified and can be processed, we remove or de-identify profile and account
              information in our active systems, including saved addresses, push tokens, and
              identity or application details where applicable. We revoke active sessions. Order,
              payment, wallet, safety, and audit records may be retained when required for legal,
              accounting, fraud-prevention, or dispute purposes, and are restricted or
              de-identified where practical. Requests may be delayed while active vendor orders,
              rider deliveries, or pending withdrawals are resolved.
            </p>
            <p>
              Vendor and rider photos and application documents are stored by Cloudinary. If you
              want a provider-hosted file removed as part of an account deletion request, identify
              it in your request so we can process the removal with the provider. Provider-side
              copies may remain until that process is complete or where retention is legally
              required.
            </p>
          </section>

          <section>
            <h2>Your choices and privacy requests</h2>
            <p>
              You can update account details and saved addresses through the app and manage
              location permissions in your device settings. You may request access to or correction
              of your information by emailing{' '}
              <a href="mailto:hello@smile.delivery">hello@smile.delivery</a>. We may verify your
              identity before acting on a request. Do not email passwords, full payment details, or
              identity documents.
            </p>
          </section>

          <section>
            <h2>Security</h2>
            <p>
              We use safeguards designed to protect personal information, including password
              hashing, encryption for sensitive identity fields, access controls, and encrypted
              connections where supported. No online service can guarantee absolute security.
            </p>
          </section>

          <section>
            <h2>Changes to this policy</h2>
            <p>
              We may update this policy when our services or data practices change. We will update
              the revision date above. If a change materially affects how we handle personal
              information, we will provide notice through the service where appropriate.
            </p>
          </section>

          <section>
            <h2>Contact</h2>
            <p>
              Smile Technologies is the developer and privacy contact for the services described
              here. For privacy questions or requests, email{' '}
              <a href="mailto:hello@smile.delivery">hello@smile.delivery</a>.
            </p>
          </section>
        </article>
      </main>
      <Footer />
    </div>
  );
}
