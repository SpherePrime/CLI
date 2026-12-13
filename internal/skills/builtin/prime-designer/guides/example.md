# Live type specimen

The product is the lettering, so give it the most area. The controls change the specimen directly. This example teaches structure and behavior, not a default theme. For a store, change the product view and selection instead; for a report, update the chart and its accessible summary.

Save the three blocks together as `index.html`, `specimen.css` and `specimen.js` to run the example without dependencies.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Type proof</title>
  <link rel="stylesheet" href="specimen.css">
  <script defer src="specimen.js"></script>
</head>
<body>
  <main class="proof">
    <header>
      <h1>Type proof</h1>
      <button type="button" id="reset">Reset sample</button>
    </header>
    <p id="sample" dir="auto">After the rain</p>
    <div class="controls">
      <label>Sample text
        <input id="copy" value="After the rain" maxlength="80">
      </label>
      <label>Typeface
        <select id="face">
          <option value="serif">Serif</option>
          <option value="system-ui">Sans serif</option>
          <option value="monospace">Monospace</option>
        </select>
      </label>
    </div>
  </main>
</body>
</html>
```

The frame grows with the words. A minimum height steadies short samples; no fixed height clips a long one. The second control gets a stable track only when room permits.

```css
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #f5f2e9;
  color: #24231f;
  font: 1rem/1.5 system-ui, sans-serif;
}
.proof {
  width: min(72rem, 100% - 2rem);
  margin: clamp(1rem, 5vw, 5rem) auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
}
h1 { margin: 0; font-size: 1.25rem; }
#sample {
  display: grid;
  align-items: center;
  min-height: 2.6em;
  margin: 1.5rem 0;
  padding-block: .3em;
  border-block: 1px solid;
  font: clamp(2.5rem, 1rem + 9vw, 9rem)/1.08 serif;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.controls, label { display: grid; gap: .5rem; min-width: 0; }
.controls { gap: 1.25rem; }
input, select, button {
  min-width: 0;
  min-height: 2.75rem;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid;
  padding: .5rem .75rem;
}
button { cursor: pointer; }
button:hover { background: #24231f; color: white; }
:focus-visible { outline: 3px solid #194bd3; outline-offset: 3px; }
@media (min-width: 40rem) {
  .controls { grid-template-columns: minmax(0, 1fr) 14rem; }
}
```

Keep one source of truth. Render from the controls on load, edits and reset. Render typed text as text, never as markup. Clearing the input should have a defined result.

```js
const copy = document.querySelector('#copy');
const face = document.querySelector('#face');
const sample = document.querySelector('#sample');

function renderProof() {
  sample.textContent = copy.value.trim() || copy.defaultValue;
  sample.style.fontFamily = face.value;
}

copy.addEventListener('input', renderProof);
face.addEventListener('change', renderProof);
document.querySelector('#reset').addEventListener('click', () => {
  copy.value = copy.defaultValue;
  face.selectedIndex = 0;
  renderProof();
});
renderProof();
```

**Check the example:** type a long unbroken word, switch to monospace, clear the field and activate Reset sample with the keyboard. The word wraps inside the rules, the type changes, clearing restores the default preview and reset restores both controls. If any step fails, fix that before polishing.
