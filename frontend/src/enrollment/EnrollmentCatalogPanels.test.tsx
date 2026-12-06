// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnrollmentTypeSelector } from './EnrollmentTypeSelector';
import { VacanciesPanel } from './VacanciesPanel';

describe('enrollment catalog panels', () => {
  afterEach(cleanup);
  it('renderiza los tipos de matrícula recibidos y permite seleccionarlos', () => {
    const onChange = vi.fn();
    render(
      <EnrollmentTypeSelector
        enrollmentTypes={[{ id: 'type-1', code: 'NUEVO', displayName: 'Matrícula nueva' }]}
        value=""
        onChange={onChange}
        loading={false}
        error={null}
      />,
    );

    fireEvent.change(screen.getByLabelText('Tipo de matrícula'), { target: { value: 'type-1' } });
    expect(screen.getByRole('option', { name: 'Matrícula nueva' })).toBeTruthy();
    expect(onChange).toHaveBeenCalledWith('type-1');
  });

  it('mantiene los IDs de periodo, nivel, grado, sección y vacante en la tarjeta', () => {
    const onSelectVacancy = vi.fn();
    render(
      <VacanciesPanel
        vacancies={[{
          id: 'vacancy-1', periodId: 'period-1', academicYear: 2027,
          educationLevelId: 'level-1', educationLevelName: 'Primaria',
          gradeId: 'grade-1', gradeName: '1.º grado', sectionId: 'section-1',
          sectionName: 'A', capacity: 20, occupiedCount: 4, availableCount: 16,
          hasAvailability: true, updatedAt: '2026-12-02T00:00:00.000Z',
        }]}
        loading={false}
        error={null}
        selectedVacancyId=""
        onSelectVacancy={onSelectVacancy}
      />,
    );

    const card = document.querySelector('[data-vacancy-id="vacancy-1"]');
    expect(card?.getAttribute('data-period-id')).toBe('period-1');
    expect(card?.getAttribute('data-level-id')).toBe('level-1');
    expect(card?.getAttribute('data-grade-id')).toBe('grade-1');
    expect(card?.getAttribute('data-section-id')).toBe('section-1');
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar vacante' }));
    expect(onSelectVacancy).toHaveBeenCalledWith('vacancy-1');
  });
});
