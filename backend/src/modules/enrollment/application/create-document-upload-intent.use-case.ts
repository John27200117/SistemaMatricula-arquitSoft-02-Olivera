import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { validateDocumentDeclaration } from '../infrastructure/document-file-validator.js';
import type { CreateDocumentUploadIntentDto } from '../presentation/dto/create-document-upload-intent.dto.js';

const UPLOAD_URL_TTL_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class CreateDocumentUploadIntentUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SupabaseDocumentStorageAdapter,
  ) {}

  async execute(requestId: string, userId: string, dto: CreateDocumentUploadIntentDto) {
    this.storage.assertConfigured();
    const extension = dto.fileExtension.toLowerCase();
    const contentType = validateDocumentDeclaration({
      fileExtension: extension,
      contentType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });

    const request = await this.prisma.enrollmentRequest.findUnique({
      where: { id: requestId },
      select: { id: true, submittedByUserId: true, requirementSetId: true, status: true },
    });
    if (!request) throw new NotFoundException('La solicitud no existe.');
    if (request.submittedByUserId !== userId) throw new ForbiddenException('No puedes cargar documentos en una solicitud ajena.');
    if (!['PENDIENTE', 'OBSERVADA'].includes(request.status)) {
      throw new ConflictException('La solicitud no admite cargas de documentos en su estado actual.');
    }

    let requirementSetItemId = dto.requirementSetItemId ?? null;
    let evidenceTypeCode: string | null = dto.evidenceTypeCode ?? null;
    if (requirementSetItemId) {
      const item = await this.prisma.requirementSetItem.findFirst({
        where: { id: requirementSetItemId, requirementSetId: request.requirementSetId },
        select: { id: true, code: true, disabilityEvidenceTypes: { select: { evidenceTypeCode: true } } },
      });
      if (!item) throw new NotFoundException('El requisito no pertenece al conjunto asociado a la solicitud.');
      if (item.code === 'DISABILITY_EVIDENCE') {
        if (!evidenceTypeCode || !item.disabilityEvidenceTypes.some((type) => type.evidenceTypeCode === evidenceTypeCode)) {
          throw new ConflictException('Seleccione una alternativa autorizada para el requisito de discapacidad.');
        }
      } else if (evidenceTypeCode) {
        throw new ConflictException('La alternativa documental solo corresponde al requisito de discapacidad.');
      }
    } else if (evidenceTypeCode) {
      throw new ConflictException('Un documento complementario no puede declarar una alternativa de discapacidad.');
    }

    let versionSeriesId: string = randomUUID();
    let category = dto.category?.trim() || null;
    if (dto.replacesDocumentId) {
      const previous = await this.prisma.requestDocument.findFirst({
        where: { id: dto.replacesDocumentId, requestId, requirementSetId: request.requirementSetId },
        select: { id: true, requirementSetItemId: true, evidenceTypeCode: true, category: true, versionSeriesId: true },
      });
      if (!previous) throw new NotFoundException('La versión que se desea reemplazar no pertenece a esta solicitud.');
      const successor = await this.prisma.requestDocument.findFirst({
        where: { supersedesDocumentId: previous.id }, select: { id: true },
      });
      if (successor) throw new ConflictException('Solo puede reemplazarse la versión vigente del documento.');
      if (dto.requirementSetItemId !== undefined && requirementSetItemId !== previous.requirementSetItemId) {
        throw new ConflictException('La nueva versión debe conservar el mismo requisito asociado.');
      }
      if (dto.category !== undefined && category !== previous.category) {
        throw new ConflictException('La nueva versión debe conservar la categoría anterior.');
      }
      category = previous.category;
      requirementSetItemId = previous.requirementSetItemId;
      versionSeriesId = previous.versionSeriesId;
      if (previous.evidenceTypeCode != null && evidenceTypeCode !== previous.evidenceTypeCode) {
        throw new ConflictException('La nueva versión debe conservar la alternativa documental anterior.');
      }
      evidenceTypeCode = previous.evidenceTypeCode ?? evidenceTypeCode;
      if (evidenceTypeCode && requirementSetItemId) {
        const currentItem = await this.prisma.requirementSetItem.findFirst({
          where: { id: requirementSetItemId, requirementSetId: request.requirementSetId },
          select: { code: true, disabilityEvidenceTypes: { select: { evidenceTypeCode: true } } },
        });
        if (currentItem?.code !== 'DISABILITY_EVIDENCE'
          || !currentItem.disabilityEvidenceTypes.some((type) => type.evidenceTypeCode === evidenceTypeCode)) {
          throw new ConflictException('La alternativa no está autorizada para el requisito y versión de la solicitud.');
        }
      }
    }

    const storageKey = `${requestId}/${randomUUID()}.${extension}`;
    const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_MS);
    const intent = await this.prisma.documentUploadIntent.create({
      data: {
        requestId,
        requirementSetId: request.requirementSetId,
        requirementSetItemId,
        evidenceTypeCode,
        requestedByUserId: userId,
        storageKey,
        fileExtension: extension,
        category,
        declaredContentType: contentType,
        declaredSizeBytes: BigInt(dto.sizeBytes),
        versionSeriesId,
        supersedesDocumentId: dto.replacesDocumentId ?? null,
        expiresAt,
      },
      select: { id: true, expiresAt: true },
    });

    // Supabase signed upload URLs are bearer capabilities and currently expire after two hours.
    // The raw storage key is never returned as a separate response field.
    const uploadUrl = await this.storage.createSignedUploadUrl(storageKey);
    return { uploadIntentId: intent.id, uploadUrl, expiresAt: intent.expiresAt };
  }
}
