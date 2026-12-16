import type {
  CreateMediaUploadRequest,
  DeleteMediaAssetResponse,
  ListMediaAssetsQuery,
  ListMediaAssetsResponse,
  MediaAssetDownloadResponse,
  MediaAssetResponse,
  MediaStorageUsageResponse,
  MediaUploadResponse,
} from '../contracts.js';
import { parseApiError, TyxterApiError } from '../api-error.js';
import type { FetchBody, HttpClient } from '../client.js';
import { isDryRunVerdict } from '../dry-run.js';
import { toQs, writeHeaders as mediaHeaders } from './internal.js';

export type MediaWriteOptions = { idempotencyKey?: string; traceId?: string };

export interface UploadMediaInput extends CreateMediaUploadRequest {
  body: FetchBody;
}

export interface UploadMediaOptions {
  createIdempotencyKey?: string;
  completeIdempotencyKey?: string;
  traceId?: string;
}

export class MediaResource {
  constructor(private readonly http: HttpClient) {}

  async createUpload(
    input: CreateMediaUploadRequest,
    options: MediaWriteOptions = {},
  ): Promise<MediaUploadResponse> {
    const headers = mediaHeaders(options);
    return this.http.request<MediaUploadResponse>('POST', '/v1/media/uploads', input, headers);
  }

  async completeUpload(
    assetId: string,
    options: MediaWriteOptions = {},
  ): Promise<MediaAssetResponse> {
    const headers = mediaHeaders(options);
    return this.http.request<MediaAssetResponse>(
      'POST',
      `/v1/media/uploads/${assetId}/complete`,
      undefined,
      headers,
    );
  }

  async retrieve(assetId: string, options: { traceId?: string } = {}): Promise<MediaAssetResponse> {
    return this.http.request<MediaAssetResponse>(
      'GET',
      `/v1/media/${assetId}`,
      undefined,
      mediaHeaders(options),
    );
  }

  async createDownloadUrl(
    assetId: string,
    options: { traceId?: string } = {},
  ): Promise<MediaAssetDownloadResponse> {
    return this.http.request<MediaAssetDownloadResponse>(
      'GET',
      `/v1/media/${assetId}/download-url`,
      undefined,
      mediaHeaders(options),
    );
  }

  async list(
    query: Partial<ListMediaAssetsQuery> = {},
    options: { traceId?: string } = {},
  ): Promise<ListMediaAssetsResponse> {
    return this.http.request<ListMediaAssetsResponse>(
      'GET',
      `/v1/media${toQs(query)}`,
      undefined,
      mediaHeaders(options),
    );
  }

  async delete(
    assetId: string,
    options: { traceId?: string } = {},
  ): Promise<DeleteMediaAssetResponse> {
    return this.http.request<DeleteMediaAssetResponse>(
      'DELETE',
      `/v1/media/${assetId}`,
      undefined,
      mediaHeaders(options),
    );
  }

  async storageUsage(options: { traceId?: string } = {}): Promise<MediaStorageUsageResponse> {
    return this.http.request<MediaStorageUsageResponse>(
      'GET',
      '/v1/media/storage-usage',
      undefined,
      mediaHeaders(options),
    );
  }

  async upload(
    input: UploadMediaInput,
    options: UploadMediaOptions = {},
  ): Promise<MediaAssetResponse> {
    const { body, ...request } = input;
    const session = await this.createUpload(request, {
      idempotencyKey: options.createIdempotencyKey,
      traceId: options.traceId,
    });
    // A dry run answers the upload session with its verdict, which has no
    // upload URL: there is nothing to upload or complete, so the verdict is the
    // answer (a client built with `dryRun: true` types it so).
    if (isDryRunVerdict(session)) return session as unknown as MediaAssetResponse;
    const upload = await this.http.requestAbsolute(
      session.upload_method,
      session.upload_url,
      body,
      session.upload_headers,
    );
    if (!upload.ok) {
      throw await uploadFailure(upload);
    }
    return this.completeUpload(session.id, {
      idempotencyKey: options.completeIdempotencyKey,
      traceId: options.traceId,
    });
  }
}

/**
 * The upload PUT answers with the standard error envelope (for example
 * `media_blob_too_large` when the body exceeds the declared `byte_length`), so
 * surface it as a `TyxterApiError` a caller can branch on by `code`.
 * A failure without that envelope, such as a proxy's HTML 502, keeps the
 * status-only message.
 */
async function uploadFailure(response: Response): Promise<Error> {
  const text = await response.text().catch(() => '');
  const error = parseApiError(response.status, parseJsonBody(text));
  return error instanceof TyxterApiError
    ? error
    : new Error(`Media upload failed with HTTP ${response.status}.`);
}

function parseJsonBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
