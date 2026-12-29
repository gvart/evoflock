import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asksYou } from '../src/asks-you.ts'

test('what asks its person for something', () => {
  for (const t of [
    'May I ask you something later?', 'The film is ready.\n\nShall I send it to the group? I would wait until noon.', 'Two ways:\n- A\n- B\n\n**Which one do you want?**',
    'Please send me the key for the shop.', 'I made three. Let me know which one you like.', 'Tell me your favourite, and I begin.', 'I still need your voice for it.', 'It is up to you.',
    'I’m waiting for your answer.', 'Shall I call it “Why do cats knead?”', 'Soll ich anfangen?', 'Sag mir, welches du willst.', 'Начать сейчас?', 'Скажи, какой вариант лучше.', '始めますか？', 'Is `a ?? b` what you want?', 'Really?!', 'On ou off ?', 'Do it now? 🙂',
    'I did it. Anything else? And which colour do you want?', 'Which one (the red one)?',
  ]) assert.equal(asksYou(t), true, t)
})

test('what only tells something', () => {
  for (const t of [
    'Dusty, and I like it.', 'Done. The clip is in home/out.mp4, 30 seconds long.', 'You asked “How many are ready?”: nine are.', '> How many are ready?\n\nNine of them.', '## What went wrong?\nThe disk was full.',
    'It reads https://example.org/list?page=2 each hour.', 'I changed `a ? b : c`.', '```js\nconst x = ok ? 1 : 2 // why?\n```\nThat is all.', 'Its type is name?: string now.',
    'All nine are trained. Let me know if you need anything.', 'It is sent. Does that help?', 'Ich bin fertig.', 'Готово, всё работает.', '',
  ]) assert.equal(asksYou(t), false, t)
})
