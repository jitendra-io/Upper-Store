const { db } = require('../config/firebase');

const REPORT_CATEGORIES = {
  malware: 'Malware or Security Risk',
  broken_download: 'Broken Download / Corrupted File',
  misleading: 'Misleading or Fake Description',
  copyright: 'Copyright / IP Infringement',
  inappropriate: 'Inappropriate or Offensive Content',
  spam: 'Spam or Scam',
  other: 'Other Issue',
};

const ALLOWED_STATUSES = ['pending', 'reviewed', 'resolved', 'dismissed'];
const MIN_MESSAGE_LENGTH = 15;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_ADMIN_NOTE_LENGTH = 1000;
const DUPLICATE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// @desc    Submit a product report (Logged-in, non-banned user)
// @route   POST /api/reports
// @access  Private (User)
const submitProductReport = async (req, res) => {
  try {
    const { productId, category, message } = req.body || {};

    if (!productId || typeof productId !== 'string') {
      return res.status(400).json({ message: 'A valid product ID is required.' });
    }
    const cleanProductId = productId.trim();
    if (!cleanProductId || cleanProductId.length > 120 || cleanProductId.includes('/')) {
      return res.status(400).json({ message: 'Invalid product ID format.' });
    }

    if (!category || typeof category !== 'string' || !Object.prototype.hasOwnProperty.call(REPORT_CATEGORIES, category.trim())) {
      return res.status(400).json({
        message: 'Please select a valid report category.',
        allowedCategories: Object.keys(REPORT_CATEGORIES),
      });
    }
    const cleanCategory = category.trim();

    if (typeof message !== 'string') {
      return res.status(400).json({ message: 'Report message is required.' });
    }
    const cleanMessage = message.trim();
    if (cleanMessage.length < MIN_MESSAGE_LENGTH || cleanMessage.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        message: `Report message must be between ${MIN_MESSAGE_LENGTH} and ${MAX_MESSAGE_LENGTH} characters.`,
      });
    }

    // Verify target product exists
    const productDoc = await db.collection('products').doc(cleanProductId).get();
    if (!productDoc.exists) {
      return res.status(404).json({ message: 'The product you are trying to report does not exist.' });
    }
    const product = productDoc.data() || {};

    // Duplicate & 24h cooldown check per user per product (sorted in memory to avoid composite index requirements)
    const existingSnap = await db
      .collection('product_reports')
      .where('productId', '==', cleanProductId)
      .where('reporterUid', '==', req.user.uid)
      .get();

    if (!existingSnap.empty) {
      const existingReports = existingSnap.docs
        .map((d) => d.data())
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

      const hasPending = existingReports.some((r) => r.status === 'pending');
      if (hasPending) {
        return res.status(409).json({
          message: 'You already have a pending report for this product. Our team is reviewing it.',
        });
      }

      const latest = existingReports[0];
      if (latest && latest.createdAt) {
        const elapsed = Date.now() - new Date(latest.createdAt).getTime();
        if (elapsed < DUPLICATE_COOLDOWN_MS) {
          const hoursRemaining = Math.ceil((DUPLICATE_COOLDOWN_MS - elapsed) / (60 * 60 * 1000));
          return res.status(429).json({
            message: `You recently reported this product. Please wait ${hoursRemaining} hour(s) before submitting another report.`,
          });
        }
      }
    }

    const now = new Date().toISOString();
    const reportData = {
      productId: cleanProductId,
      productTitle: product.title || 'Unknown Product',
      productLogo: product.logo || '',
      productDeveloperUsername:
        product.developerUsername || (product.isStoreOfficial ? 'upperstore' : ''),
      reporterUid: req.user.uid,
      reporterEmail: req.account?.email || req.user.email || '',
      reporterName:
        req.account?.name || req.account?.displayName || req.user.name || 'User',
      category: cleanCategory,
      categoryLabel: REPORT_CATEGORIES[cleanCategory],
      message: cleanMessage,
      status: 'pending',
      adminNote: '',
      createdAt: now,
      updatedAt: now,
      reviewedAt: null,
      reviewedBy: null,
    };

    const docRef = await db.collection('product_reports').add(reportData);
    console.log(
      ` [Product Report] "${reportData.productTitle}" (${cleanProductId}) reported by ${reportData.reporterEmail || req.user.uid} [${cleanCategory}]`
    );

    return res.status(201).json({
      id: docRef.id,
      status: 'pending',
      message: 'Thank you. Your report has been submitted to Upper Store administrators for review.',
    });
  } catch (error) {
    console.error('Submit product report error:', error);
    return res.status(500).json({ message: 'Unable to submit report right now. Please try again later.' });
  }
};

// @desc    Get all product reports (Admin only)
// @route   GET /api/reports/admin
// @access  Private (Admin)
const getProductReports = async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    if (statusFilter && statusFilter !== 'all' && !ALLOWED_STATUSES.includes(statusFilter)) {
      return res.status(400).json({
        message: 'Invalid status filter.',
        allowedStatuses: ALLOWED_STATUSES,
      });
    }

    const snapshot = await db.collection('product_reports').get();
    const allReports = snapshot.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const stats = {
      total: allReports.length,
      pending: 0,
      reviewed: 0,
      resolved: 0,
      dismissed: 0,
    };
    for (const r of allReports) {
      if (Object.prototype.hasOwnProperty.call(stats, r.status)) {
        stats[r.status] += 1;
      }
    }

    const reports =
      statusFilter && statusFilter !== 'all'
        ? allReports.filter((r) => r.status === statusFilter)
        : allReports;

    return res.json({ reports, stats });
  } catch (error) {
    console.error('Get product reports error:', error);
    return res.status(500).json({ message: 'Error fetching product reports.' });
  }
};

// @desc    Update status / admin note on a product report (Admin only)
// @route   PUT /api/reports/admin/:id/status
// @access  Private (Admin)
const updateProductReportStatus = async (req, res) => {
  try {
    const reportId = req.params.id;
    if (!reportId || reportId.includes('/')) {
      return res.status(400).json({ message: 'Invalid report ID.' });
    }

    const { status, adminNote } = req.body || {};
    if (!status || typeof status !== 'string' || !ALLOWED_STATUSES.includes(status.trim().toLowerCase())) {
      return res.status(400).json({
        message: 'Invalid status value.',
        allowedStatuses: ALLOWED_STATUSES,
      });
    }
    const cleanStatus = status.trim().toLowerCase();

    let cleanAdminNote;
    if (adminNote !== undefined) {
      if (typeof adminNote !== 'string') {
        return res.status(400).json({ message: 'Admin note must be text.' });
      }
      cleanAdminNote = adminNote.trim();
      if (cleanAdminNote.length > MAX_ADMIN_NOTE_LENGTH) {
        return res.status(400).json({
          message: `Admin note cannot exceed ${MAX_ADMIN_NOTE_LENGTH} characters.`,
        });
      }
    }

    const docRef = db.collection('product_reports').doc(reportId);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'Product report not found.' });
    }

    const now = new Date().toISOString();
    const updates = {
      status: cleanStatus,
      updatedAt: now,
      reviewedAt: cleanStatus === 'pending' ? null : now,
      reviewedBy: cleanStatus === 'pending' ? null : (req.admin?.email || req.admin?.uid || 'admin'),
    };
    if (cleanAdminNote !== undefined) {
      updates.adminNote = cleanAdminNote;
    }

    await docRef.update(updates);
    return res.json({ id: reportId, ...updates, message: `Report marked as ${cleanStatus}.` });
  } catch (error) {
    console.error('Update product report status error:', error);
    return res.status(500).json({ message: 'Error updating product report status.' });
  }
};

// @desc    Delete a product report (Admin only)
// @route   DELETE /api/reports/admin/:id
// @access  Private (Admin)
const deleteProductReport = async (req, res) => {
  try {
    const reportId = req.params.id;
    if (!reportId || reportId.includes('/')) {
      return res.status(400).json({ message: 'Invalid report ID.' });
    }

    const docRef = db.collection('product_reports').doc(reportId);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'Product report not found.' });
    }

    await docRef.delete();
    return res.json({ id: reportId, message: 'Product report deleted successfully.' });
  } catch (error) {
    console.error('Delete product report error:', error);
    return res.status(500).json({ message: 'Error deleting product report.' });
  }
};

module.exports = {
  REPORT_CATEGORIES,
  ALLOWED_STATUSES,
  submitProductReport,
  getProductReports,
  updateProductReportStatus,
  deleteProductReport,
};
