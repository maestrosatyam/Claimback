export interface ImageManifest { blob_id: string; content_sha256: string; mime_type: 'image/png' | 'image/jpeg'; width: number; height: number }

/**
 * The only shapes that may leave the device.
 *  - approved_source: text the user reviewed/edited (or a freshly flattened redacted image) for FIELD EXTRACTION on a device without a local model.
 *  - approved_draft:  the claim-message template text with placeholders, for wording polish. It never contains names/booking refs.
 */
export interface ApprovedPayload {
  schema_version: '3.0';
  payload_id: string;
  input_id: string;
  input_revision: number;
  scope: 'approved_source' | 'approved_draft';
  claim_kind: string;
  approved_text: string | null;
  approved_image: ImageManifest | null;
  tone: 'neutral' | 'firm' | null;
}

export type GrantStatus = 'unused' | 'claimed' | 'completed' | 'unknown' | 'revoked' | 'expired';
/** purpose hybrid_check = extraction from approved source; deeper_explanation = polish of an approved draft. */
export interface CloudGrant {
  grant_id: string;
  payload_id: string;
  input_id: string;
  input_revision: number;
  payload_sha256: string;
  scope: ApprovedPayload['scope'];
  purpose: 'hybrid_check' | 'deeper_explanation';
  allowed_mode: 'prefer_on_device' | 'only_in_cloud';
  created_at: string;
  expires_at: string;
  status: GrantStatus;
}

export type RequestedMode = 'only_on_device' | 'prefer_on_device' | 'only_in_cloud';
/** SDK_LIVE_SOURCE_UNKNOWN: a live SDK call whose inferenceSource was missing. */
export type Provenance = 'SDK_LOCAL_LIVE' | 'SDK_CLOUD_LIVE' | 'SDK_LIVE_SOURCE_UNKNOWN' | 'SYNTHETIC_FIXTURE' | 'MOCK_ONLY' | 'RECORDED_LIVE';
export interface InferenceRecord {
  run_id: string;
  input_sha256: string;
  requested_mode: RequestedMode;
  observed_source: 'on_device' | 'in_cloud' | 'unknown';
  provenance: Provenance;
  status: 'succeeded' | 'failed' | 'unknown' | 'blocked';
  sdk_version: string | null;
  model_version: string | null;
  started_at: string;
  ended_at: string | null;
}

export const LIMITS = {
  maxTextCodePoints: 6000,
  maxIntakeCodePoints: 200_000,
  maxImageBytes: 4 * 1024 * 1024,
  maxImagePixels: 4_000_000,
  maxSchemaRepairs: 1,
  maxCloudCallsPerSession: 12,
  grantLifetimeMs: 5 * 60 * 1000,
} as const;
