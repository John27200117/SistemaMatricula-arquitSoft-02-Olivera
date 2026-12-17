import { describe, expect, it, afterEach, jest } from '@jest/globals';
import { GuardianRegistrationController } from './guardian-registration.controller.js';
const original = process.env.GUARDIAN_SIGNUP_ENABLED;
afterEach(() => {
  if (original === undefined) delete process.env.GUARDIAN_SIGNUP_ENABLED;
  else process.env.GUARDIAN_SIGNUP_ENABLED = original;
});
function setup(existing = false, confirmed = true) {
  process.env.GUARDIAN_SIGNUP_ENABLED = 'true';
  const auth = { verifyAccessToken: async () => ({
    id: 'test-id', email: 'test@example.invalid', email_confirmed_at: confirmed ? 'verified' : null,
    app_metadata: { provider: 'email' }, user_metadata: { role: 'ADMINISTRADOR' },
  }) };
  const userAccount = { findUnique: async () => existing ? { id: 'known' } : null, create: jest.fn() };
  const controller = new GuardianRegistrationController(auth as never, { userAccount } as never);
  return { controller, create: userAccount.create };
}
describe('Guardian signup', () => {
  it('requires explicit enablement and a bearer token', async () => {
    const { controller } = setup();
    await expect(controller.register()).rejects.toMatchObject({ status: 401 });
    delete process.env.GUARDIAN_SIGNUP_ENABLED;
    await expect(controller.register('Bearer test')).rejects.toMatchObject({ status: 404 });
  });
  it('requires confirmed email', async () => {
    const { controller, create } = setup(false, false);
    await expect(controller.register('Bearer test')).rejects.toMatchObject({ status: 403 });
    expect(create).not.toHaveBeenCalled();
  });
  it('never adds a role to existing accounts', async () => {
    const { controller, create } = setup(true);
    await controller.register('Bearer test');
    expect(create).not.toHaveBeenCalled();
  });
  it('uses only the trusted subject and the fixed guardian role', async () => {
    const { controller, create } = setup();
    await controller.register('Bearer test');
    expect(create).toHaveBeenCalledWith({ data: { authSubject: 'test-id',
      userRoles: { create: { role: { connect: { code: 'APODERADO' } } } } }, select: { id: true } });
  });
});
