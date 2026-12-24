// J.HINTON Club — shared settings and the membership check.
// Membership lives in Stripe: an active yearly subscription tagged jh_club=yes.
// Stripe handles renewal, failed cards and cancellation, so there is no members table.

export const CLUB = {
  priceCents: parseInt(process.env.CLUB_PRICE_CENTS || '9900', 10),
  discountPercent: parseInt(process.env.CLUB_DISCOUNT_PERCENT || '20', 10),
  name: 'The J.HINTON Club',
  description: 'Annual membership · 20% off all year · complimentary piece on orders $150+ · early access to every release · your own personal stylist'
};

// Statuses that count as a current member. A member who cancels keeps
// status "active" until the end of the year they paid for, then it ends.
const MEMBER_STATUSES = new Set(['active', 'trialing']);

export async function isClubMember(stripe, email) {
  if (!email) return false;
  try {
    const customers = await stripe.customers.list({
      email: String(email).trim().toLowerCase(),
      limit: 10
    });
    for (const customer of customers.data) {
      const subs = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'all',
        limit: 20
      });
      const found = subs.data.some(
        (sub) => sub.metadata?.jh_club === 'yes' && MEMBER_STATUSES.has(sub.status)
      );
      if (found) return true;
    }
    return false;
  } catch (error) {
    console.error('Club member check failed:', error?.message || error);
    return false; // fail closed: no discount if Stripe can't be reached
  }
}

function periodEnd(sub) {
  // Newer Stripe API versions keep the period end on the subscription item.
  const ts = sub?.current_period_end || sub?.items?.data?.[0]?.current_period_end;
  return ts ? new Date(ts * 1000).toISOString().slice(0, 10) : '';
}

export function isClubJoin(session) {
  return session?.mode === 'subscription' && session?.metadata?.jh_club === 'yes';
}

// Asks j-hinton.com/club-notify.php to email you about a new member, so you can
// introduce their personal stylist. Called from api/webhook.js.
export async function notifyClubJoin(stripe, event) {
  const session = event.data.object;
  const sub = session.subscription
    ? await stripe.subscriptions.retrieve(String(session.subscription))
    : null;

  const response = await fetch(process.env.CLUB_NOTIFY_URL || 'https://j-hinton.com/club-notify.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-JH-Secret': process.env.MEMBER_CHECK_SECRET || ''
    },
    body: new URLSearchParams({
      email: String(session.customer_details?.email || session.customer_email || ''),
      name: String(session.customer_details?.name || ''),
      phone: String(session.customer_details?.phone || ''),
      joined: new Date((event.created || Date.now() / 1000) * 1000).toISOString().slice(0, 10),
      renews: periodEnd(sub),
      amount: ((session.amount_total || 0) / 100).toFixed(2),
      subscription: String(sub?.id || session.subscription || ''),
      event: event.id
    }).toString(),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`club-notify returned ${response.status}`);
}
