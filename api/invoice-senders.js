const { createInvoiceProfilesHandler } = require('./invoice-clients');

// Invoice sender profiles (who the invoice is from) for the signed-in account.
// Same contract as /api/invoice-clients: POST only, same origin, account-scoped
// by the server, compare-and-set versions on every write.
const createInvoiceSendersHandler = (options = {}) => createInvoiceProfilesHandler({ ...options, kind: 'senders' });

module.exports = createInvoiceSendersHandler();
module.exports.createInvoiceSendersHandler = createInvoiceSendersHandler;
