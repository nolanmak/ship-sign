// What a document calls itself on the page, in emails and in the agreement.
export const noun = (doc) => doc.type ?? 'proposal';
export const consentText = (doc) =>
  `I agree to sign this ${noun(doc)} electronically. My typed name is my legal signature, and ` +
  (doc.individual ? 'I am signing for myself.' : `I am authorized to sign for ${doc.client.replace(/\.$/, '')}.`);
