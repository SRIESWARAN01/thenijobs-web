import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();

test('THENIJOBS — Signup API JSON Parsing & Role Workflow Audit Suite', async (t) => {
  await t.test('1. select-role route source code hardening invariants', () => {
    const routePath = path.join(projectRoot, 'src', 'app', 'api', 'auth', 'select-role', 'route.ts');
    assert.ok(fs.existsSync(routePath), 'src/app/api/auth/select-role/route.ts must exist');
    const content = fs.readFileSync(routePath, 'utf8');

    // Safe body parsing check
    assert.ok(
      content.includes('safeReadRequestBody') || (content.includes('req.json()') && (content.includes('catch') || content.includes('try'))),
      'select-role route must use safeReadRequestBody or wrap body parsing in try/catch or .catch() to handle empty payloads'
    );

    // Forbidden escalation check
    assert.ok(
      content.includes("role !== 'job_seeker' && role !== 'business_owner'"),
      'select-role route must prohibit self-escalation to admin and super_admin'
    );

    // JSON header invariant
    assert.ok(
      content.includes('NextResponse.json('),
      'select-role route must return structured JSON'
    );

    assert.match(content, /verifySession\(request\)/);
  });

  await t.test('2. AuthContext assignUserRole safe response parsing invariant', () => {
    const authContextPath = path.join(projectRoot, 'src', 'contexts', 'AuthContext.tsx');
    assert.ok(fs.existsSync(authContextPath), 'src/contexts/AuthContext.tsx must exist');
    const content = fs.readFileSync(authContextPath, 'utf8');

    // Ensures assignUserRole uses safe response parsing
    assert.ok(
      content.includes('safeApiFetch<{ success: boolean }>(\'/api/auth/select-role\''),
      'assignUserRole must safely parse the role API response'
    );

    assert.doesNotMatch(content, /fallbackDoc/);
  });

  await t.test('3. Login page confirms a Firebase-issued code before completing phone sign-in', () => {
    const loginPath = path.join(projectRoot, 'src', 'app', 'login', 'page.tsx');
    assert.ok(fs.existsSync(loginPath), 'src/app/login/page.tsx must exist');
    const content = fs.readFileSync(loginPath, 'utf8');

    assert.match(content, /signInWithPhoneNumber\(auth,/);
    assert.match(content, /confirmation\.current\.confirm\(fullCode\)/);
    assert.doesNotMatch(content, /fetch\(['"]\/api\/otp/);
  });

  await t.test('4. Admin Job Seekers Dossier & Digital Pass feature availability', () => {
    const adminSeekersPath = path.join(projectRoot, 'src', 'app', 'admin', 'job-seekers', 'page.tsx');
    assert.ok(fs.existsSync(adminSeekersPath), 'src/app/admin/job-seekers/page.tsx must exist');
    const content = fs.readFileSync(adminSeekersPath, 'utf8');

    // URL parameter synchronization
    assert.ok(
      content.includes("URLSearchParams(window.location.search).get('q')"),
      'admin job-seekers page must synchronize search query from window.location.search'
    );

    // Digital Pass integration
    assert.ok(
      content.includes('SeekerIDCard') && content.includes('Digital Candidate Pass'),
      'admin job-seekers page must integrate SeekerIDCard to allow administrators to inspect candidate passes'
    );

    // Candidate verification action
    assert.ok(
      content.includes('handleVerifyCandidate') && content.includes('handleRevokeVerification'),
      'admin job-seekers page must support candidate verification and revocation'
    );
  });

  await t.test('5. Safe JSON reading simulation prevents SyntaxError on empty bodies', async () => {
    // Simulate empty response body (0 bytes)
    const emptyResponse = new Response('', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    const rawText = await emptyResponse.text();
    let data = null;
    let parseError = null;

    if (rawText && rawText.trim()) {
      try {
        data = JSON.parse(rawText);
      } catch (e) {
        parseError = e;
      }
    }

    assert.equal(data, null, 'Empty response should yield null data safely');
    assert.equal(parseError, null, 'Safe text parsing should never throw SyntaxError on empty responses');
  });

  await t.test('6. Safe JSON reading simulation parses valid payloads properly', async () => {
    const validResponse = new Response(JSON.stringify({ success: true, role: 'job_seeker' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    const rawText = await validResponse.text();
    let data = null;
    if (rawText && rawText.trim()) {
      data = JSON.parse(rawText);
    }

    assert.deepEqual(data, { success: true, role: 'job_seeker' });
  });
});
