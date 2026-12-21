import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Login Page Cleanup & Partner Business UI Removal', () => {
  const loginPath = path.resolve('src/app/login/page.tsx');
  const loginContent = fs.readFileSync(loginPath, 'utf-8');

  it('verifies Partner Business Account section is completely removed from login page', () => {
    assert.strictEqual(
      loginContent.includes('Partner Business Account'),
      false,
      'Partner Business Account header must not exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('Partner Business Sign In with Google'),
      false,
      'Partner Business Sign In with Google button must not exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('For registered THENIJOBS partner businesses'),
      false,
      'Partner business description text must not exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('Business Recovery →'),
      false,
      'Business Recovery link must not exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('handleBusinessGoogleLogin'),
      false,
      'handleBusinessGoogleLogin function must not exist in login/page.tsx'
    );
  });

  it('verifies standard Google sign-in and regular login functionality remains intact', () => {
    assert.strictEqual(
      loginContent.includes('Continue with Google'),
      true,
      'Standard Google sign-in button must exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('handleGoogleLogin'),
      true,
      'handleGoogleLogin handler must exist in login/page.tsx'
    );
    assert.strictEqual(
      loginContent.includes('handleEmailLogin'),
      true,
      'Email login handler must exist in login/page.tsx'
    );
  });
});

describe('Canonical Company Resolution & Duplicate Prevention Architecture', () => {
  it('reserves the slug and permanently links the owner in the same transaction', () => {
    const registration = fs.readFileSync('src/app/api/companies/onboarding/route.ts', 'utf8');
    assert.match(registration, /db\.runTransaction/);
    assert.match(registration, /existing\.data\(\)\?\.ownerId !== uid/);
    assert.match(registration, /transaction\.set\(reservation, \{ slug, companyId: ref\.id/);
    assert.match(registration, /transaction\.update\(userRef, \{\s*companyId: ref\.id/);
  });

  it('resolves owned businesses without changing membership in the browser', () => {
    const hook = fs.readFileSync('src/hooks/useEmployerCompany.ts', 'utf8');
    assert.match(hook, /where\('ownerId', '==', user.uid\)/);
    assert.doesNotMatch(hook, /setDoc|where\('ownerEmail'/);
  });
});

describe('Company Registration & Profile Creation Workflows', () => {
  const registerPath = path.resolve('src/app/company/register/page.tsx');
  const registerContent = fs.readFileSync(registerPath, 'utf-8');

  it('uses the shared onboarding API for directory registrations', () => {
    assert.match(registerContent, /await saveCompanyProfile\(\{ \.\.\.form, services \}\)/);
    assert.doesNotMatch(registerContent, /addDoc|setDoc/);
  });

  it('uses the shared onboarding API for employer edits or first registration', () => {
    const profilePath = path.resolve('src/app/employer/company-profile/page.tsx');
    const profileContent = fs.readFileSync(profilePath, 'utf-8');

    assert.strictEqual(
      profileContent.includes('useEmployerCompany'),
      true,
      'employer/company-profile must use useEmployerCompany'
    );
    assert.match(profileContent, /await saveCompanyProfile\(docData, resolvedCompany\?\.id\)/);
  });

  it('uses the shared onboarding API for seeker-to-employer requests', () => {
    const becomeEmployerPath = path.resolve('src/app/seeker/become-employer/page.tsx');
    const becomeEmployerContent = fs.readFileSync(becomeEmployerPath, 'utf-8');

    assert.match(becomeEmployerContent, /await saveCompanyProfile\(companyPayload, existingCompany\?\.id\)/);
    assert.doesNotMatch(becomeEmployerContent, /addDoc|setDoc/);
  });
});

describe('API Job Creation Authorization & Multi-Key Linking', () => {
  const jobCreateApiPath = path.resolve('src/app/api/jobs/create/route.ts');
  const jobCreateApiContent = fs.readFileSync(jobCreateApiPath, 'utf-8').replace(/\r\n/g, '\n');

  it('requires company membership without trusting matching profile email addresses', () => {
    const access = fs.readFileSync('src/lib/business/companyAccess.ts', 'utf8');
    assert.match(jobCreateApiContent, /canManageCompanyJobs\(authenticatedUid/);
    assert.match(access, /company\.ownerId === uid/);
    assert.match(access, /company\.employeeIds\.includes\(uid\)/);
    assert.doesNotMatch(access, /ownerEmail|user\.companyId/);
  });
});

describe('Employer Pages Harmonization to Canonical Company Resolution', () => {
  const pages = [
    'src/app/employer/dashboard/page.tsx',
    'src/app/employer/post-job/page.tsx',
    'src/app/employer/billing/page.tsx',
    'src/app/employer/candidates/page.tsx',
    'src/app/employer/jobs/page.tsx',
    'src/app/employer/settings/page.tsx',
    'src/app/employer/interviews/page.tsx',
    'src/app/employer/leads/page.tsx',
    'src/app/employer/reviews/page.tsx',
    'src/app/employer/reports/page.tsx',
    'src/app/employer/messages/page.tsx',
    'src/app/employer/id-card/page.tsx',
    'src/app/employer/standee/page.tsx',
    'src/app/employer/talent-search/page.tsx',
    'src/app/employer/website/page.tsx',
  ];

  for (const pagePath of pages) {
    it(`verifies ${pagePath} uses useEmployerCompany`, () => {
      const fullPath = path.resolve(pagePath);
      const content = fs.readFileSync(fullPath, 'utf-8');
      assert.strictEqual(
        content.includes('useEmployerCompany'),
        true,
        `${pagePath} must import and use useEmployerCompany`
      );
    });
  }
});
