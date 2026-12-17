import {
  Body,
  Controller,
  Get,
  Headers,
  Patch,
  Param,
  ParseUUIDPipe,
  Query,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { GetEnrollmentTypesUseCase } from '../application/get-enrollment-types.use-case.js';
import { GetAcademicCatalogUseCase } from '../application/get-academic-catalog.use-case.js';
import { GetVacanciesUseCase } from '../application/get-vacancies.use-case.js';
import { CreateEnrollmentRequestUseCase } from '../application/create-enrollment-request.use-case.js';
import { CreateNewStudentEnrollmentRequestUseCase } from '../application/create-new-student-enrollment-request.use-case.js';
import { CreateTransferEnrollmentRequestUseCase } from '../application/create-transfer-enrollment-request.use-case.js';
import { CreateEnrollmentRequestAssessmentUseCase } from '../application/create-enrollment-request-assessment.use-case.js';
import { GetHistoricalDisabilityClassificationsUseCase } from '../application/get-historical-disability-classifications.use-case.js';
import { ClassifyHistoricalDisabilityUseCase } from '../application/classify-historical-disability.use-case.js';
import { GetDisabilityPriorityPolicyUseCase } from '../application/get-disability-priority-policy.use-case.js';
import { ActivateDisabilityPriorityPolicyUseCase } from '../application/activate-disability-priority-policy.use-case.js';
import { ClassifyHistoricalDisabilityDto } from './dto/classify-historical-disability.dto.js';
import { GetEnrollmentRequestsUseCase } from '../application/get-enrollment-requests.use-case.js';
import { GetOwnEnrollmentRequestUseCase } from '../application/get-own-enrollment-request.use-case.js';
import { GetOwnEnrollmentRequestsUseCase } from '../application/get-own-enrollment-requests.use-case.js';
import { CreateEnrollmentRequestDto } from './dto/create-enrollment-request.dto.js';
import { CreateNewStudentEnrollmentRequestDto } from './dto/create-new-student-enrollment-request.dto.js';
import { CreateTransferEnrollmentRequestDto } from './dto/create-transfer-enrollment-request.dto.js';
import { CreateEnrollmentRequestAssessmentDto } from './dto/create-enrollment-request-assessment.dto.js';
import { AcademicCatalogResponseDto } from './dto/academic-catalog-response.dto.js';
import { VacancyResponseDto } from './dto/vacancy-response.dto.js';
import { SectionResponseDto } from './dto/section-response.dto.js';
import { VacancyAdminResponseDto, VacancyCapacityResponseDto } from './dto/vacancy-admin-response.dto.js';
import { CreateSectionDto } from './dto/create-section.dto.js';
import { CreateVacancyDto } from './dto/create-vacancy.dto.js';
import { UpdateVacancyCapacityDto } from './dto/update-vacancy-capacity.dto.js';
import { CreateSectionUseCase } from '../application/create-section.use-case.js';
import { GetSectionsUseCase } from '../application/get-sections.use-case.js';
import { CreateVacancyUseCase } from '../application/create-vacancy.use-case.js';
import { UpdateVacancyCapacityUseCase } from '../application/update-vacancy-capacity.use-case.js';
import { StartReviewUseCase } from '../application/start-review.use-case.js';
import { ObserveEnrollmentRequestUseCase } from '../application/observe-enrollment-request.use-case.js';
import { ObserveEnrollmentRequestDto } from './dto/observe-enrollment-request.dto.js';
import { ResubmitEnrollmentRequestUseCase } from '../application/resubmit-enrollment-request.use-case.js';
import { ResubmitEnrollmentRequestDto } from './dto/resubmit-enrollment-request.dto.js';
import { ApproveEnrollmentRequestUseCase } from '../application/approve-enrollment-request.use-case.js';
import { ApproveEnrollmentRequestDto } from './dto/approve-enrollment-request.dto.js';
import { RejectEnrollmentRequestUseCase } from '../application/reject-enrollment-request.use-case.js';
import { RejectEnrollmentRequestDto } from './dto/reject-enrollment-request.dto.js';
import { GetEnrollmentRequestByIdUseCase } from '../application/get-enrollment-request-by-id.use-case.js';
import { CreateDocumentUploadIntentUseCase } from '../application/create-document-upload-intent.use-case.js';
import { ConfirmDocumentUploadUseCase } from '../application/confirm-document-upload.use-case.js';
import { GetEnrollmentRequestDocumentsUseCase } from '../application/get-enrollment-request-documents.use-case.js';
import { CreateDocumentDownloadUrlUseCase } from '../application/create-document-download-url.use-case.js';
import { ReviewRequestDocumentUseCase } from '../application/review-request-document.use-case.js';
import { ReviewHistoricalDocumentEvidenceUseCase } from '../application/review-historical-document-evidence.use-case.js';
import { CreateDocumentUploadIntentDto } from './dto/create-document-upload-intent.dto.js';
import { ReviewRequestDocumentDto } from './dto/review-request-document.dto.js';
import { ReviewHistoricalDocumentEvidenceDto } from './dto/review-historical-document-evidence.dto.js';
import { SupabaseAuthGuard } from '../../../shared/infrastructure/auth/supabase-auth.guard.js';
import { RolesGuard } from '../../../shared/infrastructure/auth/roles.guard.js';
import { Roles } from '../../../shared/infrastructure/auth/roles.decorator.js';
import { CurrentUser } from '../../../shared/infrastructure/auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../../../shared/infrastructure/auth/authenticated-user.interface.js';

@ApiTags('enrollment')
@Controller()
export class EnrollmentCatalogController {
  constructor(
    private readonly getEnrollmentTypes: GetEnrollmentTypesUseCase,
    private readonly getAcademicCatalog: GetAcademicCatalogUseCase,
    private readonly getVacancies: GetVacanciesUseCase,
    private readonly createSection: CreateSectionUseCase,
    private readonly getSections: GetSectionsUseCase,
    private readonly createVacancy: CreateVacancyUseCase,
    private readonly updateVacancyCapacity: UpdateVacancyCapacityUseCase,
    private readonly createEnrollmentRequest: CreateEnrollmentRequestUseCase,
    private readonly createNewStudentEnrollmentRequest: CreateNewStudentEnrollmentRequestUseCase,
    private readonly createTransferEnrollmentRequest: CreateTransferEnrollmentRequestUseCase,
    private readonly createEnrollmentRequestAssessment: CreateEnrollmentRequestAssessmentUseCase,
    private readonly getHistoricalDisabilityClassifications: GetHistoricalDisabilityClassificationsUseCase,
    private readonly classifyHistoricalDisability: ClassifyHistoricalDisabilityUseCase,
    private readonly getDisabilityPriorityPolicy: GetDisabilityPriorityPolicyUseCase,
    private readonly activateDisabilityPriorityPolicy: ActivateDisabilityPriorityPolicyUseCase,
    private readonly getEnrollmentRequests: GetEnrollmentRequestsUseCase,
    private readonly getOwnEnrollmentRequest: GetOwnEnrollmentRequestUseCase,
    private readonly getOwnEnrollmentRequests: GetOwnEnrollmentRequestsUseCase,
    private readonly startReview: StartReviewUseCase,
    private readonly observeEnrollmentRequest: ObserveEnrollmentRequestUseCase,
    private readonly resubmitEnrollmentRequest: ResubmitEnrollmentRequestUseCase,
    private readonly approveEnrollmentRequest: ApproveEnrollmentRequestUseCase,
    private readonly rejectEnrollmentRequest: RejectEnrollmentRequestUseCase,
    private readonly getEnrollmentRequestById: GetEnrollmentRequestByIdUseCase,
    private readonly createDocumentUploadIntent: CreateDocumentUploadIntentUseCase,
    private readonly confirmDocumentUpload: ConfirmDocumentUploadUseCase,
    private readonly getEnrollmentRequestDocuments: GetEnrollmentRequestDocumentsUseCase,
    private readonly createDocumentDownloadUrl: CreateDocumentDownloadUrlUseCase,
    private readonly reviewRequestDocument: ReviewRequestDocumentUseCase,
    private readonly reviewHistoricalDocumentEvidence: ReviewHistoricalDocumentEvidenceUseCase,
  ) {}

  @Get('enrollment-types')
  @ApiOperation({ summary: 'Lista los tipos de matrícula activos' })
  @ApiOkResponse({
    description: 'Tipos de matrícula disponibles.',
    schema: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, code: { type: 'string' }, displayName: { type: 'string' },
    } } },
  })
  getTypes() {
    return this.getEnrollmentTypes.execute();
  }

  @Get('academic-catalog')
  @ApiOperation({ summary: 'Consulta el catálogo de periodos y estructura académica' })
  @ApiOkResponse({ type: AcademicCatalogResponseDto, description: 'Periodos, niveles, grados y secciones registrados.' })
  getAcademicCatalogList() {
    return this.getAcademicCatalog.execute();
  }

  @Get('vacancies')
  @ApiOperation({ summary: 'Consulta las vacantes registradas' })
  @ApiOkResponse({ type: VacancyResponseDto, isArray: true, description: 'Listado de vacantes y cupos disponibles.' })
  getVacanciesList() {
    return this.getVacancies.execute();
  }

  @Post('sections')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Crea una sección asociada a un grado' })
  @ApiBody({ type: CreateSectionDto })
  @ApiCreatedResponse({ type: SectionResponseDto })
  createSectionHandler(@Body() dto: CreateSectionDto) {
    return this.createSection.execute(dto);
  }

  @Get('sections')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Lista secciones con su nivel educativo y grado' })
  @ApiOkResponse({ type: SectionResponseDto, isArray: true })
  getSectionsHandler() {
    return this.getSections.execute();
  }

  @Post('vacancies')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Crea una vacante para un periodo, grado y sección' })
  @ApiBody({ type: CreateVacancyDto })
  @ApiCreatedResponse({ type: VacancyAdminResponseDto })
  createVacancyHandler(@Body() dto: CreateVacancyDto) {
    return this.createVacancy.execute(dto);
  }

  @Patch('vacancies/:id/capacity')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Actualiza la capacidad de una vacante' })
  @ApiBody({ type: UpdateVacancyCapacityDto })
  @ApiParam({ name: 'id', description: 'Identificador UUID de la vacante', format: 'uuid' })
  @ApiOkResponse({ type: VacancyCapacityResponseDto })
  updateVacancyCapacityHandler(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateVacancyCapacityDto,
  ) {
    return this.updateVacancyCapacity.execute(id, dto.capacity);
  }

  @Post('enrollment-requests')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({
    summary: 'Registra una solicitud para un estudiante existente',
    description: 'Requiere que el apoderado autenticado esté vinculado al estudiante. La solicitud no reserva cupo. Idempotency-Key es obligatorio.',
  })
  @ApiBody({ type: CreateEnrollmentRequestDto })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Clave única del intento (8–128 caracteres alfanuméricos o . _ ~ -).' })
  @ApiCreatedResponse({
    description: 'Solicitud registrada correctamente. En un replay puede devolver el status y cuerpo HTTP almacenados.',
    headers: { 'Idempotency-Replayed': { description: 'true cuando se reproduce el resultado almacenado.', schema: { type: 'string' } } },
    schema: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, studentId: { type: 'string', format: 'uuid' },
      submittedByUserId: { type: 'string', format: 'uuid' }, vacancyId: { type: 'string', format: 'uuid' },
      periodId: { type: 'string', format: 'uuid' }, requirementSetId: { type: 'string', format: 'uuid' },
      status: { type: 'string', example: 'PENDIENTE' }, createdAt: { type: 'string', format: 'date-time' },
    } },
  })
  @ApiBadRequestResponse({ description: 'DTO o Idempotency-Key inválidos; tipo inactivo o conjunto publicado no disponible.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'El usuario no tiene rol APODERADO o no está vinculado al estudiante.' })
  @ApiNotFoundResponse({ description: 'Estudiante o vacante inexistente.' })
  @ApiConflictResponse({ description: 'Cupo no disponible, matrícula/solicitud activa duplicada o conflicto de idempotencia.' })
  createRequest(
    @Body() dto: CreateEnrollmentRequestDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.createEnrollmentRequest.execute(dto, user.id, idempotencyKey)
      .then((outcome) => {
        response.status(outcome.status);
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (outcome.replayed) response.setHeader('Idempotency-Replayed', 'true');
        return outcome.body;
      });
  }

  @Post('enrollment-requests/new-student')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({
    summary: 'Registra una solicitud de matrícula para un alumno nuevo',
    description: 'Guarda los datos declarados en EnrollmentRequestApplicant; no crea Student ni Enrollment y no reserva cupo. Los campos personales de applicant son opcionales en el DTO actual.',
  })
  @ApiBody({ type: CreateNewStudentEnrollmentRequestDto })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Clave única del intento (8–128 caracteres alfanuméricos o . _ ~ -).' })
  @ApiCreatedResponse({
    description: 'Solicitud NEW_STUDENT registrada; studentId es null. En un replay se devuelve el resultado HTTP almacenado.',
    headers: { 'Idempotency-Replayed': { description: 'true cuando se reproduce el resultado almacenado.', schema: { type: 'string' } } },
    schema: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, requestKind: { type: 'string', example: 'NEW_STUDENT' },
      studentId: { type: 'string', format: 'uuid', nullable: true }, submittedByUserId: { type: 'string', format: 'uuid' },
      vacancyId: { type: 'string', format: 'uuid' }, periodId: { type: 'string', format: 'uuid' },
      requirementSetId: { type: 'string', format: 'uuid' }, status: { type: 'string', example: 'PENDIENTE' },
      createdAt: { type: 'string', format: 'date-time' },
    } },
  })
  @ApiBadRequestResponse({ description: 'DTO o Idempotency-Key inválidos; tipo inactivo o conjunto publicado no disponible.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'El usuario no tiene rol APODERADO.' })
  @ApiNotFoundResponse({ description: 'Vacante inexistente.' })
  @ApiConflictResponse({ description: 'Vacante sin cupos o conflicto de idempotencia.' })
  createNewStudentRequest(
    @Body() dto: CreateNewStudentEnrollmentRequestDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.createNewStudentEnrollmentRequest.execute(dto, user.id, idempotencyKey)
      .then((outcome) => {
        response.status(outcome.status);
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (outcome.replayed) response.setHeader('Idempotency-Replayed', 'true');
        return outcome.body;
      });
  }

  @Post('enrollment-requests/transfer')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Crea una solicitud de traslado provisional', description: 'Exige TRASLADO activo, institución de procedencia y conjunto publicado no vacío. No crea Student ni asigna vacante hasta la aprobación.' })
  @ApiBody({ type: CreateTransferEnrollmentRequestDto })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ description: 'Solicitud TRANSFER registrada; la vacante es una preferencia.' })
  createTransferRequest(
    @Body() dto: CreateTransferEnrollmentRequestDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.createTransferEnrollmentRequest.execute(dto, user.id, idempotencyKey).then((outcome) => {
      response.status(outcome.status);
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (outcome.replayed) response.setHeader('Idempotency-Replayed', 'true');
      return outcome.body;
    });
  }

  @Get('enrollment-requests')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR', 'SECRETARIA')
  @ApiOperation({ summary: 'Lista solicitudes para revisión administrativa', description: 'Devuelve la lista completa sin paginación ni filtros de servidor. applicant contiene solo el nombre básico derivado, no submittedData.' })
  @ApiOkResponse({
    description: 'Arreglo completo sin paginación. El postulante solo contiene nombre básico; no se incluye submittedData.',
    schema: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, requestKind: { type: 'string', nullable: true },
      studentId: { type: 'string', format: 'uuid', nullable: true }, submittedByUserId: { type: 'string', format: 'uuid' },
      vacancyId: { type: 'string', format: 'uuid' }, periodId: { type: 'string', format: 'uuid' },
      requirementSetId: { type: 'string', format: 'uuid' }, status: { type: 'string' },
      createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' },
      student: { type: 'object', nullable: true, properties: {
        givenNames: { type: 'string', nullable: true }, paternalSurname: { type: 'string', nullable: true }, maternalSurname: { type: 'string', nullable: true },
      } }, applicant: { type: 'object', nullable: true, properties: { name: { type: 'string', nullable: true } } },
    } } },
  })
  getRequests() {
    return this.getEnrollmentRequests.execute();
  }

  @Get('enrollment-requests/mine')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Lista las solicitudes del apoderado autenticado', description: 'El usuario se obtiene del token; no acepta userId. La respuesta contiene resumen académico y nombres básicos.' })
  @ApiOkResponse({
    description: 'Solicitudes propias ordenadas de más reciente a más antigua; incluye resumen académico y nombres básicos.',
    schema: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, requestKind: { type: 'string', nullable: true }, status: { type: 'string' },
      createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' },
      student: { type: 'object', nullable: true }, applicant: { type: 'object', nullable: true },
      academicYear: { type: 'integer' }, educationLevelName: { type: 'string' }, gradeName: { type: 'string' }, sectionName: { type: 'string' },
    } } },
  })
  getOwnRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.getOwnEnrollmentRequests.execute(user.id);
  }
  
  @Post('enrollment-requests/:id/start-review')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Inicia la revisión administrativa de una solicitud', description: 'Solo permite la transición PENDIENTE → EN_REVISION. No requiere cuerpo ni Idempotency-Key.' })
  @ApiCreatedResponse({ description: 'Revisión iniciada correctamente.', schema: {
    type: 'object', properties: {
      requestId: { type: 'string', format: 'uuid' }, previousStatus: { type: 'string' }, currentStatus: { type: 'string' },
      review: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, requestId: { type: 'string', format: 'uuid' }, actorUserId: { type: 'string', format: 'uuid' }, action: { type: 'string' }, comment: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' } } },
    },
  } })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol ADMINISTRADOR.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente.' })
  @ApiConflictResponse({ description: 'La solicitud no está PENDIENTE o cambió durante la operación.' })
  startReviewRequest(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.startReview.execute(id, user.id);
  }
  
  @Post('enrollment-requests/:id/observe')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Registra una observación en una solicitud de matrícula', description: 'Solo permite EN_REVISION → OBSERVADA. El comentario queda en RequestReview. No requiere Idempotency-Key.' })
  @ApiBody({ type: ObserveEnrollmentRequestDto })
  @ApiCreatedResponse({ description: 'Solicitud observada correctamente.', schema: {
    type: 'object', properties: {
      requestId: { type: 'string', format: 'uuid' }, previousStatus: { type: 'string' }, currentStatus: { type: 'string' },
      review: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, requestId: { type: 'string', format: 'uuid' }, actorUserId: { type: 'string', format: 'uuid' }, action: { type: 'string' }, comment: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' } } },
    },
  } })
  @ApiBadRequestResponse({ description: 'Comentario no válido: debe tener entre 5 y 1000 caracteres.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol ADMINISTRADOR.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente.' })
  @ApiConflictResponse({ description: 'La solicitud no está EN_REVISION o cambió durante la operación.' })
  observeRequest(
    @Param('id') id: string,
    @Body() dto: ObserveEnrollmentRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.observeEnrollmentRequest.execute(id, {
      actorUserId: user.id,
      comment: dto.comment,
    });
  }

  @Post('enrollment-requests/:id/resubmit')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Subsanar y volver a presentar una solicitud observada', description: 'Solo permite OBSERVADA → PENDIENTE. NEW_STUDENT requiere applicant con datos corregidos; RATIFICATION omite applicant y conserva la validación de GuardianStudent. No requiere Idempotency-Key.' })
  @ApiBody({ type: ResubmitEnrollmentRequestDto, required: false })
  @ApiCreatedResponse({ description: 'Solicitud subsanada correctamente.', schema: {
    type: 'object', properties: {
      requestId: { type: 'string', format: 'uuid' }, previousStatus: { type: 'string' }, currentStatus: { type: 'string' },
      review: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, requestId: { type: 'string', format: 'uuid' }, actorUserId: { type: 'string', format: 'uuid' }, action: { type: 'string' }, comment: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' } } },
    },
  } })
  @ApiBadRequestResponse({ description: 'Datos de postulante no válidos o enviados a una RATIFICATION.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'El usuario no es titular de la solicitud o no está vinculado al estudiante.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente.' })
  @ApiConflictResponse({ description: 'La solicitud no está OBSERVADA o cambió durante la operación.' })
  resubmitRequest(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ResubmitEnrollmentRequestDto = {},
  ) {
    return this.resubmitEnrollmentRequest.execute(id, user.id, dto.applicant);
  }

  @Get('enrollment-requests/:id/mine')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Consulta el detalle de una solicitud propia', description: 'Filtra por ID y submittedByUserId autenticado. Incluye solo acciones OBSERVADA y SUBSANADA (acción, comentario y fecha), sin actorUserId.' })
  @ApiOkResponse({
    description: 'Solicitud propia, datos provisionales y acciones del ciclo de observación/subsanación; sin actorUserId.',
    schema: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, requestKind: { type: 'string', nullable: true },
      studentId: { type: 'string', format: 'uuid', nullable: true }, status: { type: 'string' },
      createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' },
      applicant: { type: 'object', nullable: true, properties: { submittedData: { type: 'object', additionalProperties: true } } },
      reviews: { type: 'array', items: { type: 'object', properties: {
        action: { type: 'string', enum: ['OBSERVADA', 'SUBSANADA'] }, comment: { type: 'string', nullable: true },
        createdAt: { type: 'string', format: 'date-time' },
      } } },
    } },
  })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol APODERADO.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente o no perteneciente al apoderado.' })
  getOwnEnrollmentRequestHandler(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.getOwnEnrollmentRequest.execute(id, user.id);
  }

  @Post('enrollment-requests/:id/documents/upload-intents')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Solicita una autorización temporal para cargar un documento propio' })
  @ApiBody({ type: CreateDocumentUploadIntentDto })
  @ApiCreatedResponse({ description: 'Autorización temporal de carga creada. La respuesta no contiene storageKey.' })
  createDocumentUploadIntentHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDocumentUploadIntentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.createDocumentUploadIntent.execute(id, user.id, dto);
  }

  @Post('enrollment-requests/:id/documents/upload-intents/:intentId/confirm')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO')
  @ApiOperation({ summary: 'Confirma una carga propia después de verificar el objeto almacenado' })
  @ApiCreatedResponse({ description: 'Metadatos documentales registrados tras validar el archivo físico.' })
  confirmDocumentUploadHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('intentId', ParseUUIDPipe) intentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.confirmDocumentUpload.execute(id, intentId, user.id);
  }

  @Get('enrollment-requests/:id/documents')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO', 'ADMINISTRADOR')
  @ApiOperation({ summary: 'Lista metadatos documentales para el titular o un administrador' })
  @ApiOkResponse({ description: 'Metadatos sin storageKey ni URLs firmadas permanentes.' })
  getEnrollmentRequestDocumentsHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return user.roles.includes('ADMINISTRADOR')
      ? this.getEnrollmentRequestDocuments.executeAdmin(id)
      : this.getEnrollmentRequestDocuments.executeOwn(id, user.id);
  }

  @Post('enrollment-requests/:id/documents/:documentId/download-url')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('APODERADO', 'ADMINISTRADOR')
  @ApiOperation({ summary: 'Crea una URL temporal de descarga con duración de cinco minutos' })
  @ApiCreatedResponse({ description: 'URL firmada temporal; no se almacena en la base de datos.' })
  createDocumentDownloadUrlHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.createDocumentDownloadUrl.execute(id, documentId, user.id, user.roles);
  }

  @Post('enrollment-requests/:id/documents/:documentId/reviews')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Registra una decisión de revisión manual de un documento' })
  @ApiBody({ type: ReviewRequestDocumentDto })
  @ApiCreatedResponse({ description: 'Decisión documental registrada en el historial.' })
  reviewRequestDocumentHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: ReviewRequestDocumentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reviewRequestDocument.execute(id, documentId, user.id, dto);
  }

  @Post('enrollment-requests/:id/documents/:documentId/historical-evidence-reviews')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Registra una revisión append-only de evidencia documental histórica sin clasificar automáticamente la matrícula.' })
  @ApiBody({ type: ReviewHistoricalDocumentEvidenceDto })
  @ApiCreatedResponse({ description: 'Alternativa verificada, decisión, justificación, revisor y fecha quedan en un historial independiente.' })
  reviewHistoricalDocumentEvidenceHandler(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: ReviewHistoricalDocumentEvidenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reviewHistoricalDocumentEvidence.execute(id, documentId, user.id, dto);
  }

  @Post('enrollment-requests/:id/assessments')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Registra una evaluación administrativa inmutable de prioridad, aplicabilidad, integridad de evidencia o elegibilidad de traslado.' })
  @ApiBody({ type: CreateEnrollmentRequestAssessmentDto })
  @ApiCreatedResponse({ description: 'Evaluación append-only creada con revisor y fecha del backend.' })
  createRequestAssessment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateEnrollmentRequestAssessmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.createEnrollmentRequestAssessment.execute(id, user.id, dto);
  }

  @Get('enrollments/historical-disability-classifications')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Lista matrículas aprobadas de 2027 pendientes de clasificación histórica de discapacidad.' })
  @ApiQuery({ name: 'periodId', required: true, format: 'uuid' })
  @ApiOkResponse({ description: 'Matrículas con discapacidadPriorityEligible NULL. Usar requestId para revisar el expediente administrativo.' })
  getHistoricalDisabilityClassificationsHandler(@Query('periodId', ParseUUIDPipe) periodId: string) {
    return this.getHistoricalDisabilityClassifications.execute(periodId);
  }

  @Post('enrollments/:enrollmentId/disability-classification')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Registra una clasificación histórica definitiva de discapacidad sin reabrir la solicitud.' })
  @ApiBody({ type: ClassifyHistoricalDisabilityDto })
  @ApiCreatedResponse({ description: 'Clasificación inmutable con responsable, fecha y evidencia.' })
  classifyHistoricalDisabilityHandler(
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
    @Body() dto: ClassifyHistoricalDisabilityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.classifyHistoricalDisability.execute(enrollmentId, user.id, dto);
  }

  @Get('academic-periods/:periodId/disability-priority-policy')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Consulta si el límite de dos matrículas con prioridad está habilitado y si el periodo está listo para activarlo.' })
  getDisabilityPriorityPolicyHandler(@Param('periodId', ParseUUIDPipe) periodId: string) {
    return this.getDisabilityPriorityPolicy.execute(periodId);
  }

  @Post('academic-periods/:periodId/disability-priority-policy/activate')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Activa irreversiblemente el límite por aula solo si todas las matrículas del periodo 2027 están clasificadas.' })
  @ApiCreatedResponse({ description: 'Política activada con responsable y fecha.' })
  activateDisabilityPriorityPolicyHandler(@Param('periodId', ParseUUIDPipe) periodId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.activateDisabilityPriorityPolicy.execute(periodId, user.id);
  }
  
  @Post('enrollment-requests/:id/approve')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Aprueba una solicitud y registra la matrícula', description: 'Solo permite EN_REVISION. La vacante asignada puede diferir de la preferencia, pero debe pertenecer al mismo periodo y grado. NEW_STUDENT y TRANSFER crean Student solo dentro de la aprobación; RATIFICATION reutiliza el existente. Valida requisitos, evaluaciones y capacidad en una transacción.' })
  @ApiBody({
    type: ApproveEnrollmentRequestDto,
    required: false,
    description: 'Para NEW_STUDENT y TRANSFER, documentType y documentNumber deben seleccionar un documento declarado; assignedVacancyId es opcional y debe corresponder al periodo y grado de la solicitud. Para RATIFICATION/legacy, el cuerpo puede omitirse.',
  })
  @ApiCreatedResponse({ description: 'Solicitud aprobada y matrícula registrada.', schema: {
    type: 'object', properties: {
      requestId: { type: 'string', format: 'uuid' }, previousStatus: { type: 'string' }, currentStatus: { type: 'string' },
      student: { type: 'object', nullable: true }, enrollment: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, approvedAt: { type: 'string', format: 'date-time' } } },
      vacancy: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, previousOccupiedCount: { type: 'integer' }, currentOccupiedCount: { type: 'integer' }, capacity: { type: 'integer' } } },
      review: { type: 'object' },
    },
  } })
  @ApiBadRequestResponse({ description: 'Documento definitivo ausente o no declarado por el postulante.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol ADMINISTRADOR.' })
  @ApiNotFoundResponse({ description: 'Solicitud o vacante inexistente.' })
  @ApiConflictResponse({ description: 'Estado incompatible, requisitos o evaluaciones incompletos, identidad duplicada, límite de prioridad alcanzado o vacante agotada/concurrente.' })
  approveRequest(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ApproveEnrollmentRequestDto = {},
  ) {
    return this.approveEnrollmentRequest.execute(id, {
      actorUserId: user.id,
    }, dto);
  }
  
  @Post('enrollment-requests/:id/reject')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Rechaza una solicitud de matrícula', description: 'Solo permite EN_REVISION → RECHAZADA. El motivo se registra como comentario de RequestReview. No requiere Idempotency-Key.' })
  @ApiBody({ type: RejectEnrollmentRequestDto })
  @ApiCreatedResponse({ description: 'Solicitud rechazada correctamente.', schema: {
    type: 'object', properties: {
      requestId: { type: 'string', format: 'uuid' }, previousStatus: { type: 'string' }, currentStatus: { type: 'string' }, review: { type: 'object' },
    },
  } })
  @ApiBadRequestResponse({ description: 'Comentario no válido: debe tener entre 5 y 1000 caracteres.' })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol ADMINISTRADOR.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente.' })
  @ApiConflictResponse({ description: 'La solicitud no está EN_REVISION o cambió durante la operación.' })
  rejectRequest(
    @Param('id') id: string,
    @Body() dto: RejectEnrollmentRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.rejectEnrollmentRequest.execute(id, {
      actorUserId: user.id,
      comment: dto.comment,
    });
  }
  
  @Get('enrollment-requests/:id')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMINISTRADOR')
  @ApiOperation({ summary: 'Consulta el expediente administrativo de una solicitud', description: 'Incluye los ítems del conjunto asociado, su obligatoriedad/orden y hasDocumentRecord por asociación exacta. Ese indicador no confirma disponibilidad física ni verificación del archivo.' })
  @ApiOkResponse({
    description: 'Detalle de solicitud, estudiante/postulante, vacante, periodo, requisitos, metadatos documentales e historial administrativo.',
    schema: { type: 'object', properties: {
      id: { type: 'string', format: 'uuid' }, requestKind: { type: 'string', nullable: true },
      studentId: { type: 'string', format: 'uuid', nullable: true }, status: { type: 'string' },
      applicant: { type: 'object', nullable: true, properties: { submittedData: { type: 'object', additionalProperties: true } } },
      requirementSet: { type: 'object', nullable: true, properties: {
        id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, versionNo: { type: 'integer' },
        items: { type: 'array', items: { type: 'object', properties: {
          id: { type: 'string', format: 'uuid' }, name: { type: 'string' }, description: { type: 'string', nullable: true },
          isRequired: { type: 'boolean' }, displayOrder: { type: 'integer' }, hasDocumentRecord: { type: 'boolean' },
        } } },
      } },
      documents: { type: 'array', items: { type: 'object' } },
      reviews: { type: 'array', items: { type: 'object' } },
    } },
  })
  @ApiUnauthorizedResponse({ description: 'Token Bearer ausente, inválido o vencido.' })
  @ApiForbiddenResponse({ description: 'Se requiere el rol ADMINISTRADOR.' })
  @ApiNotFoundResponse({ description: 'Solicitud inexistente.' })
  getEnrollmentRequestByIdHandler(@Param('id') id: string) {
    return this.getEnrollmentRequestById.execute(id);
  }
}
