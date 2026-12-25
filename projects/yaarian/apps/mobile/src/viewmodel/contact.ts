/** Where to write to us: a question to the user, to be filled before release (T-053 S2b). Null shows nothing. */
export const CONTACT_ADDRESS: string | null = null;

export const contactLine = (address: string | null): string | null => (address === null ? null : `Questions? Write to ${address}.`);
