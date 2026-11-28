import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { readLocalObject, resolvePublicAcl, s3Client } from '../src/s3.js';

test('resolvePublicAcl returns public-read only when S3_PUBLIC_ACL is enabled', () => {
  assert.equal(resolvePublicAcl(true), 'public-read');
  assert.equal(resolvePublicAcl(false), undefined);
});

test('mock S3 client supports Readable stream uploads and cleanup', async () => {
  const key = `sources/phase01-stream-test-${Date.now()}/input.mp4`;
  const payload = Buffer.from('phase01-test-video-stream');

  await s3Client.send(new PutObjectCommand({
    Bucket: 'hovod',
    Key: key,
    Body: Readable.from([payload]),
    ContentType: 'video/mp4',
  }));

  const stored = await readLocalObject(key);
  assert.ok(stored);
  assert.equal(stored.contentType, 'video/mp4');
  assert.equal(stored.body.toString('utf8'), 'phase01-test-video-stream');

  await s3Client.send(new DeleteObjectCommand({
    Bucket: 'hovod',
    Key: key,
  }));
});
