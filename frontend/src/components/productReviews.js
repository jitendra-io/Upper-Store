// The API substitutes these example records when a demo listing has no reviews.
const examples = new Set(['demo-1/rev-1', 'demo-1/rev-2', 'demo-2/rev-3']);

export function productReviews(productId, reviews) {
  if (!Array.isArray(reviews)) return [];
  return reviews.filter(review => review && !examples.has(productId + '/' + review.id)
    && Number(review.rating) > 0 && Number(review.rating) <= 5);
}

export function reviewPlan(review) {
  const membership = review.userMembership || review.membership;
  if (!membership || membership.isCancelled || membership.cancelledAt ||
      !(new Date(membership.validUntil) > new Date())) return 'free';
  return ['elite', 'pro'].includes(membership.plan) ? membership.plan : 'free';
}
