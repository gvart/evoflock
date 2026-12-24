const gone = location.hash === '#gone'
let touched = false
$('address').addEventListener('input', () => { touched = true })

follow((s) => {
  if (!touched && s.origin) $('address').value = s.origin
  if (!gone) return
  $('title').textContent = 'It does not answer'
  $('lead').textContent = 'The computer may be off, or in another network. They go on without this window, and it opens as soon as they can be reached.'
  $('again').hidden = false
  $('go').textContent = 'Use this address'
  $('go').classList.remove('main')
  $('again').classList.add('main')
}).then(() => { (gone ? $('again') : $('address')).focus() })

$('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  $('said').textContent = ''
  $('go').disabled = true
  try { await call('connect', $('address').value) } catch (err) {
    $('said').textContent = err.message
    $('address').focus()
  } finally { $('go').disabled = false }
})
$('again').addEventListener('click', async () => {
  $('said').textContent = ''
  $('again').disabled = true
  await call('retry').catch(() => {})
  // reached, and this page is replaced; still here means it was not
  $('again').disabled = false
  $('again').focus()
  $('said').textContent = 'Still no answer.'
})
