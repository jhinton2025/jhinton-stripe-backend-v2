// api/club-webhook.js — Stripe calls this when a checkout finishes.
// For new J.HINTON Club memberships it asks j-hinton.com/club-notify.php to email you,
// so you can introduce the member's personal stylist.
//
// Security: the request body is never trusted. We only take the event ID from it and
// fetch the real event from Stripe with your secret key, so a fake request can't trigger an email.

const Stripe = require('stripe');
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

function periodEnd(sub) {
  // Newer Stripe API versions keep the period end on the subscription item.
  const ts = sub?.current_period_end || sub?.items?.data?.[0]?.current_period_end;
  return ts ? new Date(ts * 1000).toISOString().slice(0, 10) : '';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

  let event;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const id = String(body.id || '');
    if (!/^evt_[A-Za-z0-9]+$/.test(id)) return res.status(400).json({ error: 'Bad event.' });
    event = await stripe.events.retrieve(id);
  } catch (error) {
    console.error('Club webhook: could not load event:', error?.message || error);
    return res.status(400).json({ error: 'Unknown event.' });
  }

  const session = event?.data?.object;
  const isClubJoin =
    event.type === 'checkout.session.completed' &&
    session?.mode === 'subscription' &&
    session?.metadata?.jh_club === 'yes';

  if (!isClubJoin) return res.status(200).json({ received: true, ignored: true });

  try {
    const sub = session.subscription
      ? await stripe.subscriptions.retrieve(String(session.subscription))
      : null;

    const payload = new URLSearchParams({
      email: String(session.customer_details?.email || session.customer_email || ''),
      name: String(session.customer_details?.name || ''),
      phone: String(session.customer_details?.phone || ''),
      joined: new Date((event.created || Date.now() / 1000) * 1000).toISOString().slice(0, 10),
      renews: periodEnd(sub),
      amount: ((session.amount_total || 0) / 100).toFixed(2),
      subscription: String(sub?.id || session.subscription || ''),
      event: event.id
    });

    const url = process.env.CLUB_NOTIFY_URL || 'https://j-hinton.com/club-notify.php';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-JH-Secret': process.env.MEMBER_CHECK_SECRET || ''
      },
      body: payload.toString()
    });
    if (!response.ok) throw new Error(`club-notify returned ${response.status}`);

    return res.status(200).json({ received: true, notified: true });
  } catch (error) {
    console.error('Club webhook: notify failed:', error?.message || error);
    // A non-200 makes Stripe retry later, so a brief outage doesn't lose the email.
    return res.status(500).json({ error: 'Notify failed.' });
  }
};
