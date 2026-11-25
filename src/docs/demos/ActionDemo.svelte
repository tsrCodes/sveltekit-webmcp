<script lang="ts">
	import * as z from 'zod';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { actionTool } from '#lib/kit/index.js';
	import { Button } from '#docs/components/ui/button/index.js';
	import { Input } from '#docs/components/ui/input/index.js';
	import { Label } from '#docs/components/ui/label/index.js';
	import Demo from '#docs/components/Demo.svelte';

	interface SubscribeForm {
		email?: string;
		error?: string;
		subscribed?: string;
		weekly?: boolean;
	}

	actionTool({
		name: 'docs_subscribe',
		description: 'Subscribe an email address to the demo newsletter',
		action: '?/subscribe',
		input: z.object({
			email: z.string().describe('Email address'),
			weekly: z.boolean().optional().describe('Weekly digest instead of every post')
		})
	});

	const form = $derived(page.form as SubscribeForm | null);
</script>

<Demo>
	<form class="grid gap-3" method="POST" action="?/subscribe" use:enhance>
		<div class="grid gap-1.5">
			<Label for="subscribe-email">Email</Label>
			<Input id="subscribe-email" name="email" type="email" value={form?.email ?? ''} />
			{#if form?.error}
				<p class="text-destructive">{form.error}</p>
			{/if}
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<Button type="submit">Subscribe</Button>
			{#if form?.subscribed}
				<span class="text-muted-foreground" aria-live="polite">
					Subscribed {form.subscribed}{form.weekly ? ' (weekly)' : ''}
				</span>
			{/if}
		</div>
	</form>
</Demo>
