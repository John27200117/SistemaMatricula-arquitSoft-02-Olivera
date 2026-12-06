import {
  normalizeStudentIdentity,
  normalizeStudentIdentityPart,
  studentIdentityKey,
} from './student-identity.js';

describe('student identity normalization', () => {
  it('trims outer spaces and uppercases letters', () => {
    expect(normalizeStudentIdentity(' dni ', ' ab-12 ')).toEqual({
      documentType: 'DNI',
      documentNumber: 'AB-12',
    });
  });

  it('preserves internal spaces and punctuation', () => {
    expect(normalizeStudentIdentityPart(' ab 12-x ')).toBe('AB 12-X');
  });

  it('does not treat different document types as the same identity', () => {
    expect(studentIdentityKey('DNI', '123')).not.toBe(studentIdentityKey('CE', '123'));
  });

  it('normalizes case and outer spaces to the same identity key', () => {
    expect(studentIdentityKey(' dni ', ' ab-12 ')).toBe(studentIdentityKey('DNI', 'AB-12'));
  });

  it('preserves internal spaces and hyphens as identity-significant', () => {
    expect(studentIdentityKey('DNI', 'AB 12')).not.toBe(studentIdentityKey('DNI', 'AB12'));
    expect(studentIdentityKey('DNI', 'AB-12')).not.toBe(studentIdentityKey('DNI', 'AB12'));
  });

  it('normalizes null-equivalent blank values to empty strings for the partial-index policy', () => {
    expect(normalizeStudentIdentity('   ', '  ')).toEqual({ documentType: '', documentNumber: '' });
  });
});
