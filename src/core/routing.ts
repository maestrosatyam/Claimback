export type Scope = 'unreviewed_input' | 'approved_draft' | 'approved_source';
export type Intent = 'private_check' | 'hybrid_check' | 'deeper_explanation';
export type DeviceState = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unknown';
export type Network = 'online' | 'offline' | 'unknown';
export type GrantState = 'none' | 'valid' | 'expired' | 'revoked' | 'used' | 'stale_revision' | 'digest_mismatch' | 'purpose_mismatch' | 'invalid';
export interface Decision { dispatchAllowed: boolean; sdkMode: 'only_on_device' | 'prefer_on_device' | 'only_in_cloud' | null; reason: string }

export function route(a: { scope: Scope; intent: Intent; device: DeviceState; network: Network; grant: GrantState }): Decision {
  const d = (dispatchAllowed: boolean, sdkMode: Decision['sdkMode'], reason: string): Decision => ({ dispatchAllowed, sdkMode, reason });
  if (a.scope === 'unreviewed_input') {
    if (a.intent !== 'private_check') return d(false, null, 'review_original_before_cloud_task');
    if (a.device === 'available') return d(true, 'only_on_device', 'private_first_check');
    return d(false, null, 'manual_review_or_prepare_device');
  }
  if (a.intent === 'private_check') {
    return a.device === 'available' ? d(true, 'only_on_device', 'approved_content_can_also_stay_local') : d(false, null, 'local_device_unavailable');
  }
  if (a.intent === 'deeper_explanation') {
    return a.grant === 'valid' && a.network === 'online' ? d(true, 'only_in_cloud', 'approved_deeper_check') : d(false, null, 'current_grant_and_connection_required');
  }
  if (a.grant === 'valid' && a.network === 'online') return d(true, 'prefer_on_device', 'approved_fallback_permitted');
  if (a.device === 'available') return d(true, 'only_on_device', 'local_check_without_cloud_permission');
  return d(false, null, 'review_and_approve_or_prepare_local_device');
}
