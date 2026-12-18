// api/create-club-session.js — starts a J.HINTON Club membership ($99/year, renews automatically).
// Called from j-hinton.com/club.html. Stripe Checkout collects the card and creates the
// yearly subscription; the subscription's jh_club=yes tag is what makes someone a member.

const Stripe = require('stripe');
const { CLUB, isClubMember } = require('../lib/club.js');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://j-hinton.com');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

  try {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured.');

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const email = String(body.email || '').trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (body.agreeRenewal !== true) {
      return res.status(400).json({ error: 'Please agree to the membership terms to continue.' });
    }

    // One membership per email.
    if (await isClubMember(stripe, email)) {
      return res.status(409).json({ error: "You're already a member of The J.HINTON Club." });
    }

    const price = (CLUB.priceCents / 100).toFixed(2);

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer_email: email,
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: CLUB.name,
            description: CLUB.description,
            images: ['https://j-hinton.com/jh-monogram.png']
          },
          unit_amount: CLUB.priceCents,
          recurring: { interval: 'year' }
        },
        quantity: 1
      }],
      subscription_data: {
        metadata: { jh_club: 'yes', source: 'j-hinton.com/club' }
      },
      metadata: { jh_club: 'yes' },
      custom_text: {
        submit: {
          message: `Your membership renews automatically every year at $${price} until you cancel. ` +
                   'Cancel anytime from the Manage Membership link on j-hinton.com/club.html; ' +
                   "you'll keep your benefits through the end of the year you paid for."
        }
      },
      success_url: 'https://j-hinton.com/club.html?joined=1',
      cancel_url: 'https://j-hinton.com/club.html?cancelled=1'
    });

    return res.status(200).json({ url: session.url });
  } catch (error) {
    console.error('Club session error:', error);
    return res.status(400).json({ error: 'Unable to start your membership. Please try again.' });
  }
};
