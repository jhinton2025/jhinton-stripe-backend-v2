// J.HINTON Club — shared settings and the membership check.
// Membership lives in Stripe: an active yearly subscription tagged jh_club=yes.
// Stripe handles renewal, failed cards and cancellation, so there is no members table.

const CLUB = {
  priceCents: parseInt(process.env.CLUB_PRICE_CENTS || '9900', 10),
  discountPercent: parseInt(process.env.CLUB_DISCOUNT_PERCENT || '20', 10),
  name: 'The J.HINTON Club',
  description: 'Annual membership · 20% off all year · complimentary piece on orders $150+ · early access to every release · your own personal stylist'
};

// Statuses that count as a current member. A member who cancels keeps
// status "active" until the end of the year they paid for, then it ends.
const MEMBER_STATUSES = new Set(['active', 'trialing']);

async function isClubMember(stripe, email) {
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

module.exports = { CLUB, isClubMember };
