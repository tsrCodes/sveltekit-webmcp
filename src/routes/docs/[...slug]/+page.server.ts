import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';

// A classic form action for the actionTool() demo on the kit page.
export const actions: Actions = {
	subscribe: async ({ request }) => {
		const data = await request.formData();
		const email = String(data.get('email') ?? '').trim();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			return fail(400, { email, error: 'Enter a valid email address' });
		}
		const weekly = data.get('weekly') === 'true';
		return { subscribed: email, weekly };
	}
};
