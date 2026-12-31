import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVELOPER_PROFILE,
  VERIFIED_PROJECTS,
  VERIFIED_PROJECT_TECH,
  VERIFIED_SKILLS,
  isValidExternalUrl,
} from './aboutProfile';

test('developer profile URLs are valid https links', () => {
  assert.equal(isValidExternalUrl(DEVELOPER_PROFILE.portfolioUrl), true);
  assert.equal(isValidExternalUrl(DEVELOPER_PROFILE.telegramUrl), true);
  assert.equal(isValidExternalUrl(DEVELOPER_PROFILE.githubUrl), true);
  assert.equal(isValidExternalUrl(DEVELOPER_PROFILE.facebookUrl), true);
  assert.equal(isValidExternalUrl('javascript:alert(1)'), false);
  assert.equal(isValidExternalUrl('not-a-url'), false);
});

test('verified projects have unique ids and valid optional liveUrls', () => {
  const ids = new Set<string>();
  for (const project of VERIFIED_PROJECTS) {
    assert.ok(!ids.has(project.id), `Duplicate project id: ${project.id}`);
    ids.add(project.id);
    assert.ok(project.stack.length > 0, `Project ${project.id} must have stack items`);
    if (project.liveUrl) {
      assert.equal(isValidExternalUrl(project.liveUrl), true, `Invalid URL for ${project.id}`);
    }
  }
  assert.equal(VERIFIED_PROJECTS.length, 6);
});

test('skills and project tech lists are non-empty', () => {
  assert.equal(VERIFIED_SKILLS.length, 4);
  for (const group of VERIFIED_SKILLS) {
    assert.ok(group.items.length > 0);
  }
  assert.ok(VERIFIED_PROJECT_TECH.length >= 6);
});
