// Storage identifiers only. These keys never establish account authorization.
export const INVOICE_DRAFT_KEY = 'popcon-invoice-draft-v1';

export const getInvoiceDraftKey = user => {
  if (!/^[a-f0-9]{64}$/.test(user?.id || '')) return null;
  // Preserve the original owner's saved draft. Customers never read this key.
  if (user.role === 'admin') return INVOICE_DRAFT_KEY;
  return user.role === 'customer' ? `${INVOICE_DRAFT_KEY}:${user.id}` : null;
};
