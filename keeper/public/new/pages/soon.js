// Stands in for a page that is not built yet. Whoever builds it replaces the stub in pages/<name>.js.
import { html } from '../lib/view.js'
export default { view: (cx) => html`<div class="none"><h1>${cx.route.title}</h1><p>This page moves over from the old look soon. Until then you find it there.</p><a class="btn pri" href="/">Open the old look</a></div>` }
