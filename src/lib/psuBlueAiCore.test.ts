import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPsuBlueModelChain,
  extractChatCompletionText,
  extractJsonObject,
} from './psuBlueAiCore.ts';

test('extractChatCompletionText handles standard JSON and SSE chunk streams', () => {
  const standard = JSON.stringify({
    choices: [{ message: { content: '{"ok":true,"thai":"พร้อมใช้งาน"}' } }],
  });
  assert.equal(extractChatCompletionText(standard), '{"ok":true,"thai":"พร้อมใช้งาน"}');

  const sse = [
    'data: {"choices":[{"delta":{"content":"{\\"ok\\":true,"}}]}',
    '',
    'data: {"choices":[{"delta":{"content":"\\"thai\\":\\"สำเร็จ\\"}"}}]}',
    'data: [DONE]',
  ].join('\n');
  assert.equal(extractChatCompletionText(sse), '{"ok":true,"thai":"สำเร็จ"}');
});

test('extractJsonObject parses fenced markdown and prose-wrapped JSON', () => {
  assert.deepEqual(extractJsonObject('```json\n{"a":1,"b":"ไทย"}\n```'), { a: 1, b: 'ไทย' });
  assert.deepEqual(extractJsonObject('ผลวิเคราะห์:\n{"score":5}\nขอบคุณ'), { score: 5 });
  assert.equal(extractJsonObject('[1,2,3]'), null);
});

test('buildPsuBlueModelChain routes vision requests away from text-only flagship models', () => {
  const textChain = buildPsuBlueModelChain({ hasImages: false });
  assert.equal(textChain[0], 'qwen/qwen4-max');
  assert.ok(textChain.includes('PSU-LLM2/psu-qwen'));

  // ถ้าส่งภาพพร้อมระบุ qwen/qwen4-max (ไม่รองรับ vision) ให้ข้ามไปโมเดล vision ทันที
  const visionChain = buildPsuBlueModelChain({ hasImages: true, preferredModel: 'qwen/qwen4-max' });
  assert.equal(visionChain[0], 'anthropic/claude-haiku-5.5');
  assert.equal(visionChain.includes('qwen/qwen4-max'), false);

  const visionPreferred = buildPsuBlueModelChain({ hasImages: true, preferredModel: 'openai/gpt-6-luna' });
  assert.equal(visionPreferred[0], 'openai/gpt-6-luna');
});
