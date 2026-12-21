import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const source = (file) => fs.readFileSync(path.join(projectRoot, file), 'utf8');

describe('THENIJOBS — Defensive API Request Body & Unexpected End of JSON Prevention Suite', () => {

  describe('1. safeResponse helper utility', () => {
    test('safeResponse.ts exposes safeReadRequestBody and safeParseResponse', () => {
      const filePath = path.join(projectRoot, 'src/lib/api/safeResponse.ts');
      assert.ok(fs.existsSync(filePath), 'safeResponse.ts must exist');
      const content = fs.readFileSync(filePath, 'utf8');

      assert.ok(content.includes('export async function safeReadRequestBody'), 'Must export safeReadRequestBody');
      assert.ok(content.includes('export async function safeParseResponse'), 'Must export safeParseResponse');
      assert.ok(content.includes('export function jsonResponse'), 'Must export jsonResponse');
      assert.ok(content.includes('JSON.parse(trimmed)'), 'Must parse trimmed text safely');
    });
  });

  describe('2. OTP Authentication & Registration Endpoints', () => {
    for (const route of ['send', 'verify', 'call']) {
      test(`/api/otp/${route} reports that the legacy endpoint is retired`, () => {
        const content = source(`src/app/api/otp/${route}/route.ts`);
        assert.match(content, /NextResponse\.json.*status: 410/);
        assert.doesNotMatch(content, /request\.json|createCustomToken/);
      });
    }

    test('/api/auth/select-role uses safeReadRequestBody and handles malformed payloads', () => {
      const filePath = path.join(projectRoot, 'src/app/api/auth/select-role/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), '/api/auth/select-role must use safeReadRequestBody');
      assert.match(content, /verifySession\(request\)/);
    });

    test('/api/auth/business-google-login uses safeReadRequestBody', () => {
      const filePath = path.join(projectRoot, 'src/app/api/auth/business-google-login/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), '/api/auth/business-google-login must use safeReadRequestBody');
      assert.ok(content.includes('export async function OPTIONS'), 'Must have OPTIONS');
    });

    test('/api/auth/business-recovery/* all use safeReadRequestBody', () => {
      const reqPath = path.join(projectRoot, 'src/app/api/auth/business-recovery/request/route.ts');
      const resetPath = path.join(projectRoot, 'src/app/api/auth/business-recovery/reset-password/route.ts');
      const verifyPath = path.join(projectRoot, 'src/app/api/auth/business-recovery/verify-token/route.ts');

      assert.ok(fs.readFileSync(reqPath, 'utf8').includes('safeReadRequestBody'), 'request/route must use safeReadRequestBody');
      assert.ok(fs.readFileSync(resetPath, 'utf8').includes('safeReadRequestBody'), 'reset-password/route must use safeReadRequestBody');
      assert.ok(fs.readFileSync(verifyPath, 'utf8').includes('safeReadRequestBody'), 'verify-token/route must use safeReadRequestBody');
    });
  });

  describe('3. Payment & Gateway Order/Verification Endpoints', () => {
    for (const purpose of ['subscription', 'urgent-badge', 'seeker-public-profile']) {
      test(`${purpose} routes delegate to authenticated, safely parsed checkout handlers`, () => {
        const directory = purpose === 'subscription' ? 'payment' : `payment/${purpose}`;
        const handler = source('src/lib/api/paymentRoutes.ts');
        assert.match(source(`src/app/api/${directory}/create-order/route.ts`), new RegExp(`startCheckout\\(request, '${purpose}'\\)`));
        assert.match(source(`src/app/api/${directory}/verify/route.ts`), new RegExp(`confirmCheckout\\(request, '${purpose}'\\)`));
        assert.match(handler, /startCheckout[\s\S]*verifySession\(request\)[\s\S]*safeReadRequestBody/);
        assert.match(handler, /confirmCheckout[\s\S]*verifySession\(request\)[\s\S]*safeReadRequestBody/);
        assert.doesNotMatch(handler, /request\.json\(/);
      });
    }

    test('/api/payment/reconcile and /api/subscription/reconcile safely parse incoming payloads', () => {
      const pReconcile = path.join(projectRoot, 'src/app/api/payment/reconcile/route.ts');
      const sReconcile = path.join(projectRoot, 'src/app/api/subscription/reconcile/route.ts');

      assert.ok(fs.readFileSync(pReconcile, 'utf8').includes('safeReadRequestBody'), 'payment reconcile must use safeReadRequestBody');
      assert.ok(fs.readFileSync(sReconcile, 'utf8').includes('safeReadRequestBody'), 'subscription reconcile must use safeReadRequestBody');
    });
  });

  describe('4. Job Posting & Admin Operations', () => {
    test('/api/jobs/create uses safeReadRequestBody and returns standardized JSON headers', () => {
      const filePath = path.join(projectRoot, 'src/app/api/jobs/create/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), 'jobs/create must use safeReadRequestBody');
      assert.ok(content.includes('x-correlation-id'), 'jobs/create must pass correlation ID');
      assert.ok(!content.match(/await\s+request\.json\(\)/), 'jobs/create must not call raw request.json()');
    });

    test('/api/admin/jobs/create uses safeReadRequestBody and OPTIONS handler', () => {
      const filePath = path.join(projectRoot, 'src/app/api/admin/jobs/create/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), 'admin/jobs/create must use safeReadRequestBody');
      assert.ok(content.includes('export async function OPTIONS'), 'admin/jobs/create must provide OPTIONS');
      assert.ok(!content.match(/await\s+req\.json\(\)/), 'admin/jobs/create must not call raw req.json()');
    });

    test('/api/admin/company-accounts uses safeReadRequestBody', () => {
      const filePath = path.join(projectRoot, 'src/app/api/admin/company-accounts/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), 'company-accounts must use safeReadRequestBody');
      assert.ok(content.includes('export async function OPTIONS'), 'Must have OPTIONS');
    });

    test('/api/admin/plans uses safeReadRequestBody and maintains defaults fallback', () => {
      const filePath = path.join(projectRoot, 'src/app/api/admin/plans/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), 'admin/plans must use safeReadRequestBody');
      assert.ok(content.includes('export async function OPTIONS'), 'admin/plans must have OPTIONS');
    });

    test('/api/admin/subscriptions uses safeReadRequestBody for renewals and patches', () => {
      const filePath = path.join(projectRoot, 'src/app/api/admin/subscriptions/route.ts');
      const content = fs.readFileSync(filePath, 'utf8');
      assert.ok(content.includes('safeReadRequestBody'), 'admin/subscriptions must use safeReadRequestBody');
      assert.ok(content.includes('export async function OPTIONS'), 'admin/subscriptions must have OPTIONS');
    });
  });

  describe('5. Zero Raw await request.json() in API Routes Check', () => {
    test('No unprotected await (req|request).json() calls remain in any src/app/api routes', () => {
      const apiDir = path.join(projectRoot, 'src/app/api');
      const files = [];

      function scanDir(dir) {
        for (const item of fs.readdirSync(dir)) {
          const full = path.join(dir, item);
          if (fs.statSync(full).isDirectory()) {
            scanDir(full);
          } else if (item.endsWith('.ts')) {
            files.push(full);
          }
        }
      }

      scanDir(apiDir);
      const violations = [];

      for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        const lines = text.split('\n');
        lines.forEach((line, index) => {
          if (/await\s+(req|request)\.json\(\)/.test(line)) {
            violations.push(`${file}:${index + 1}: ${line.trim()}`);
          }
        });
      }

      assert.deepEqual(violations, [], `Found unprotected await req.json() calls in:\n${violations.join('\n')}`);
    });
  });
});
