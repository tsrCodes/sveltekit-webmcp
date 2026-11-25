<script lang="ts">
	import Feature from '#docs/components/Feature.svelte';
	import CommandDemo from '#docs/demos/CommandDemo.svelte';
	import ActionDemo from '#docs/demos/ActionDemo.svelte';
	import FormDemo from '#docs/demos/FormDemo.svelte';
	import QueryDemo from '#docs/demos/QueryDemo.svelte';
</script>

These tools call real SvelteKit remote functions. Schemas live in a shared module, because Kit does not allow exporting them from a `.remote.ts` file.

<Feature id="F13" />

The schema is checked on the client for the agent's benefit; the server validates again. Because the real command runs, single-flight refreshes keep working: the list below updates after each call.

```ts
// todos.schema.ts
export const addTodoSchema = z.object({ text: z.string().min(1) });

// todos.remote.ts
export const addTodo = command(addTodoSchema, async ({ text }) => {
	/* db */
});

// +page.svelte
commandTool(addTodo, {
	name: 'add_todo',
	description: 'Add a todo',
	input: addTodoSchema,
	consequential: true
});
```

<CommandDemo />

<Feature id="F14" />

Same shape, read-only by default, returns the awaited query value. Works with `query.batch` too. Use `toArg` for queries that take a plain value.

```ts
queryTool(getTodos, { name: 'list_todos', description: 'List todos' });
```

<QueryDemo />

<Feature id="F15" />

An attachment on the form. When the agent calls it, the fields are filled (the user sees it happen), the form is submitted through the element, and the tool returns `result`, or the field issues as an `isError` result so the agent can fix them and retry. Consequential by default.

```svelte
<form
	{...createPost}
	{@attach formTool(createPost, {
		name: 'create_post',
		description: 'Write and publish a blog post',
		input: postSchema
	})}
>
	<input {...createPost.fields.title.as('text')} />
	<textarea {...createPost.fields.content.as('text')}></textarea>
	<button>Publish</button>
</form>
```

<FormDemo />

<Feature id="F25" />

For classic form actions, the `export const actions` in `+page.server.ts` that most apps
already have. The agent's input is posted as form data, the same request `use:enhance` sends,
and the agent gets the action's answer back:

| The action                   | The agent gets                                                 |
| ---------------------------- | -------------------------------------------------------------- |
| returns data                 | that data, or `Submitted`                                      |
| returns `fail(400, { ... })` | an `isError` result with the status and data, to fix and retry |
| redirects                    | `Submitted, then redirected to /thanks`                        |
| throws                       | an `isError` result with the message                           |

The page updates like it does after `use:enhance`: data is refreshed on success, `page.form` is
set, and redirects are followed. Consequential by default.

```svelte
<script lang="ts">
	import * as z from 'zod';
	import { actionTool } from 'sveltekit-webmcp/kit';

	actionTool({
		name: 'subscribe',
		description: 'Subscribe an email address to the newsletter',
		action: '?/subscribe',
		input: z.object({ email: z.email(), weekly: z.boolean().optional() })
	});
</script>
```

Form actions read `FormData`, so every value arrives as text: numbers and booleans as
`'3'` and `'true'`, arrays as repeated fields, files as files, nested objects as JSON. Parse
them on the server as you would for a normal form, for example with `z.coerce.number()`. When
the action expects something else, such as a checkbox that sends `on`, pass `toFormData`:

```ts
actionTool({
	name: 'mark_done',
	description: 'Mark a todo as done',
	action: '/todos?/done',
	input: z.object({ id: z.string(), done: z.boolean() }),
	toFormData: ({ id, done }) => {
		const data = new FormData();
		data.set('id', id);
		if (done) data.set('done', 'on');
		return data;
	}
});
```

Set `update: false` to leave the page alone, or pass a function to handle the result yourself.

<ActionDemo />
