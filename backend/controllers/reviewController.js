const { db } = require('../config/firebase');
const cacheService = require('../services/cacheService');

// Baseline fallback ratings for initial visual appeal
const DEMO_REVIEWS = {
  'demo-1': [
    {
      id: 'rev-1',
      productId: 'demo-1',
      userName: 'Alex Rivers',
      userEmail: 'alex@example.com',
      userAvatar: 'https://api.dicebear.com/7.x/initials/svg?seed=alex@example.com&backgroundColor=d4af37&textColor=000000',
      rating: 5,
      comment: 'Exceptional dark mode UI kit! The glassmorphism components fit our React enterprise app perfectly.',
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    },
    {
      id: 'rev-2',
      productId: 'demo-1',
      userName: 'Elena Rostova',
      userEmail: 'elena@example.com',
      userAvatar: 'https://api.dicebear.com/7.x/initials/svg?seed=elena@example.com&backgroundColor=d4af37&textColor=000000',
      rating: 4.5,
      comment: 'Very clean CSS architecture. Loved the gold color tokens.',
      createdAt: new Date(Date.now() - 86400000 * 6).toISOString(),
    }
  ],
  'demo-2': [
    {
      id: 'rev-3',
      productId: 'demo-2',
      userName: 'Marcus Vance',
      userEmail: 'marcus@example.com',
      userAvatar: 'https://api.dicebear.com/7.x/initials/svg?seed=marcus@example.com&backgroundColor=d4af37&textColor=000000',
      rating: 5,
      comment: 'Smooth download performance! The APK installed cleanly with zero issues on Android 14.',
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    }
  ]
};

// Reviews retain the membership at submission. Resolve the current public tier
// by the verified account email, never by display name or profile picture.
const freeTier = { plan: 'free', badge: null, ring: null, validUntil: null };
function publicTier(m) {
  if (!m || !['pro', 'elite'].includes(m.plan) || m.isCancelled || m.cancelledAt) return freeTier;
  const expiry = m.validUntil?.toDate?.() ?? new Date(m.validUntil);
  if (!(expiry.getTime() > Date.now())) return freeTier;
  const elite = m.plan === 'elite';
  return {
    plan: m.plan,
    badge: m.badge || (elite ? 'crimson' : 'gold'),
    ring: m.ring || (elite ? 'crimson_white' : 'yellow_white'),
    validUntil: expiry.toISOString(),
  };
}

async function withCurrentTiers(reviews) {
  const normalize = email => String(email || '').trim().toLowerCase();
  const emails = [...new Set(reviews.map(r => normalize(r.userEmail)).filter(Boolean))];
  const tiers = new Map();
  for (let i = 0; i < emails.length; i += 30) {
    try {
      const accounts = await db.collection('users').where('email', 'in', emails.slice(i, i + 30))
        .select('email', 'membership').get();
      for (const doc of accounts.docs) {
        const { email, membership } = doc.data();
        tiers.set(normalize(email), publicTier(membership));
      }
    } catch (error) {
      // Keep reviews readable without awarding unverified badges.
      console.warn('Review membership lookup failed', error.code);
    }
  }
  return reviews.map(review => {
    const tier = tiers.get(normalize(review.userEmail)) || freeTier;
    return { ...review, userMembership: tier, membership: tier };
  });
}

// @desc    Get all reviews for a product
// @route   GET /api/reviews/product/:productId
// @access  Public
const getProductReviews = async (req, res) => {
  const { productId } = req.params;
  const cacheKey = `reviews_${productId}`;

  try {
    const isHit = cacheService.get(cacheKey) !== null;
    const result = await cacheService.getOrSet(cacheKey, async () => {
      const snapshot = await db.collection('reviews').where('productId', '==', productId).get();
      let reviews = [];

      if (!snapshot.empty) {
        reviews = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      } else if (DEMO_REVIEWS[productId]) {
        reviews = DEMO_REVIEWS[productId];
      }

      if (!snapshot.empty) reviews = await withCurrentTiers(reviews);
      const getVipRank = review => ({ elite: 2, pro: 1 }[review.userMembership?.plan] || 0);

      reviews.sort((a, b) => {
        const rankDiff = getVipRank(b) - getVipRank(a);
        if (rankDiff !== 0) return rankDiff;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });

      const totalRatings = reviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
      const averageRating = reviews.length > 0 ? Number((totalRatings / reviews.length).toFixed(1)) : 5.0;

      return {
        productId,
        reviews,
        reviewsCount: reviews.length,
        averageRating,
      };
    }, 30);

    res.setHeader('X-Cache-Status', isHit ? 'HIT' : 'MISS');
    res.json(result);
  } catch (error) {
    console.error('Error fetching reviews:', error);
    const fallbackList = DEMO_REVIEWS[productId] || [];
    const total = fallbackList.reduce((acc, r) => acc + r.rating, 0);
    res.json({
      productId,
      reviews: fallbackList,
      reviewsCount: fallbackList.length,
      averageRating: fallbackList.length > 0 ? Number((total / fallbackList.length).toFixed(1)) : 5.0,
    });
  }
};

// @desc    Add or Update a review for a product
// @route   POST /api/reviews/product/:productId
// @access  Protected (Verified User)
const addOrUpdateReview = async (req, res) => {
  const { productId } = req.params;
  const { userEmail, userName, userAvatar, rating, comment } = req.body;

  // 1. Determine verified user identity from authenticated JWT token
  let cleanEmail = (req.user?.email || '').trim().toLowerCase();
  if (!cleanEmail && req.user?.uid) {
    const userDoc = await db.collection('users').doc(req.user.uid).get();
    if (userDoc.exists) {
      cleanEmail = (userDoc.data().email || '').trim().toLowerCase();
    }
  }

  if (!cleanEmail) {
    return res.status(401).json({ message: 'Authentication required: Verified email missing from token.' });
  }

  // Prevent author spoofing if userEmail is supplied in body
  if (userEmail && userEmail.trim().toLowerCase() !== cleanEmail && req.user?.role !== 'admin') {
    return res.status(403).json({
      message: 'Forbidden: You cannot submit reviews under another user’s email address.',
    });
  }

  const numericRating = Number(rating);
  if (!numericRating || isNaN(numericRating) || numericRating < 1 || numericRating > 5) {
    return res.status(400).json({ message: 'Rating must be a number between 1 and 5 stars.' });
  }

  const cleanComment = typeof comment === 'string' ? comment.trim() : '';
  if (!cleanComment || cleanComment.length < 3) {
    return res.status(400).json({ message: 'Please write a review comment (minimum 3 characters).' });
  }
  if (cleanComment.length > 1000) {
    return res.status(400).json({ message: 'Review comment cannot exceed 1000 characters.' });
  }

  try {
    // Check if user account is banned in Firestore
    const userSnapshot = await db.collection('users').where('email', '==', cleanEmail).get();
    if (!userSnapshot.empty && userSnapshot.docs[0].data().isBanned) {
      return res.status(403).json({
        message: 'Your account has been banned. You cannot submit product reviews while banned.',
      });
    }

    const userMembership = publicTier(userSnapshot.docs[0]?.data().membership);

    const reviewId = `${productId}_${cleanEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const docRef = db.collection('reviews').doc(reviewId);

    const reviewData = {
      productId,
      userEmail: cleanEmail,
      userName: userName ? userName.trim() : cleanEmail.split('@')[0],
      userAvatar: userAvatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanEmail)}&backgroundColor=d4af37&textColor=000000`,
      rating: numericRating,
      comment: cleanComment,
      userMembership,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    await docRef.set(reviewData, { merge: true });

    // Recalculate average rating & reviews count for product
    const allSnapshot = await db.collection('reviews').where('productId', '==', productId).get();
    const allReviews = allSnapshot.docs.map(doc => doc.data());
    const totalRatings = allReviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    const averageRating = allReviews.length > 0 ? Number((totalRatings / allReviews.length).toFixed(1)) : Number(rating);

    // Update products document in Firestore if it exists
    const productRef = db.collection('products').doc(productId);
    const prodDoc = await productRef.get();
    if (prodDoc.exists) {
      await productRef.update({
        averageRating,
        reviewsCount: allReviews.length,
      });
    }

    // Real-time cache invalidation for catalog & reviews
    cacheService.invalidate(`reviews_${productId}`);
    cacheService.invalidate('all_reviews');
    cacheService.invalidate('products_list');

    res.status(201).json({
      message: 'Review submitted successfully!',
      review: { id: reviewId, ...reviewData },
      averageRating,
      reviewsCount: allReviews.length,
    });
  } catch (error) {
    console.error('Error submitting review:', error);
    res.status(500).json({ message: 'Failed to submit product review.' });
  }
};

// @desc    Delete a review for a product
// @route   DELETE /api/reviews/:reviewId
// @access  Protected (Review Author or Admin)
const deleteReview = async (req, res) => {
  const { reviewId } = req.params;

  try {
    let docRef = db.collection('reviews').doc(reviewId);
    let doc = await docRef.get();

    // Fallback: If not found by document ID, try finding by field 'id'
    if (!doc.exists) {
      const snapById = await db.collection('reviews').where('id', '==', reviewId).limit(1).get();
      if (!snapById.empty) {
        doc = snapById.docs[0];
        docRef = doc.ref;
      }
    }

    if (!doc.exists) {
      return res.status(404).json({ message: 'Review not found.' });
    }

    const reviewData = doc.data();
    const productId = reviewData.productId;
    const reviewOwnerEmail = (reviewData.userEmail || '').trim().toLowerCase();
    const reviewOwnerUid = reviewData.userId || reviewData.userUid || null;

    // Verify ownership: Admin OR verified author (by email or UID)
    if (req.user?.role !== 'admin') {
      let requesterEmail = (req.user?.email || '').trim().toLowerCase();
      const requesterUid = req.user?.uid || req.user?.id || null;

      if (!requesterEmail && requesterUid) {
        const userDoc = await db.collection('users').doc(requesterUid).get();
        if (userDoc.exists) {
          requesterEmail = (userDoc.data().email || '').trim().toLowerCase();
        }
      }

      const isEmailMatch = requesterEmail && reviewOwnerEmail && requesterEmail === reviewOwnerEmail;
      const isUidMatch = requesterUid && reviewOwnerUid && String(requesterUid) === String(reviewOwnerUid);

      if (!isEmailMatch && !isUidMatch) {
        return res.status(403).json({
          message: 'Forbidden: You are not authorized to delete another user’s review.',
        });
      }
    }

    await docRef.delete();

    // Recalculate average rating & reviews count for product
    const allSnapshot = await db.collection('reviews').where('productId', '==', productId).get();
    const remainingReviews = allSnapshot.docs.map(d => d.data());
    const totalRatings = remainingReviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    const averageRating = remainingReviews.length > 0 ? Number((totalRatings / remainingReviews.length).toFixed(1)) : 5.0;

    const productRef = db.collection('products').doc(productId);
    const prodDoc = await productRef.get();
    if (prodDoc.exists) {
      await productRef.update({
        averageRating,
        reviewsCount: remainingReviews.length,
      });
    }

    // Invalidate review and product caches immediately
    cacheService.invalidate(`reviews_${productId}`);
    cacheService.invalidate('all_reviews');
    cacheService.invalidate('products_list');

    res.json({
      message: 'Review deleted successfully.',
      productId,
      averageRating,
      reviewsCount: remainingReviews.length,
    });
  } catch (error) {
    console.error('Error deleting review:', error);
    res.status(500).json({ message: 'Failed to delete review.' });
  }
};

// @desc    Get all reviews written across all products
// @route   GET /api/reviews/all
// @access  Public / Admin
const getAllReviews = async (req, res) => {
  try {
    const snapshot = await db.collection('reviews').get();
    let reviews = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    // Include demo fallback reviews if no database reviews for those products
    Object.values(DEMO_REVIEWS).forEach(list => {
      list.forEach(demoR => {
        if (!reviews.some(r => r.id === demoR.id)) {
          reviews.push(demoR);
        }
      });
    });

    res.json(reviews);
  } catch (error) {
    console.error('Error fetching all reviews:', error);
    res.status(500).json({ message: 'Failed to fetch reviews.' });
  }
};

// @desc    Get all reviews written by a specific user email
// @route   GET /api/reviews/user/:email
// @access  Public / Admin
const getUserReviews = async (req, res) => {
  const { email } = req.params;
  try {
    const cleanEmail = email.trim().toLowerCase();
    const snapshot = await db.collection('reviews').where('userEmail', '==', cleanEmail).get();
    let reviews = [];

    if (!snapshot.empty) {
      reviews = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }

    // Check demo reviews fallback
    Object.values(DEMO_REVIEWS).forEach(list => {
      const matches = list.filter(r => r.userEmail?.trim().toLowerCase() === cleanEmail);
      matches.forEach(m => {
        if (!reviews.some(r => r.id === m.id)) {
          reviews.push(m);
        }
      });
    });

    res.json(reviews);
  } catch (error) {
    console.error('Error fetching user reviews:', error);
    res.status(500).json({ message: 'Failed to fetch user reviews.' });
  }
};

module.exports = {
  getProductReviews,
  addOrUpdateReview,
  deleteReview,
  getAllReviews,
  getUserReviews,
};
