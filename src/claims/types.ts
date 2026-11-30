export type ClaimKind = 'flight_disruption' | 'order_not_delivered' | 'faulty_goods' | 'withdrawal_14_day' | 'unauthorised_charge' | 'rail_delay' | 'baggage_problem' | 'package_holiday' | 'subscription_charge' | 'general_complaint' | 'consumer_forum';
export type Jurisdiction = 'EU' | 'UK' | 'US' | 'IN';

/** Outcome vocabulary. None of these means "you will win" or "the company is guilty". */
export type ClaimState = 'may_qualify' | 'needs_more_information' | 'does_not_appear_to_qualify' | 'outside_scope' | 'depends_on_policy';

export interface Basis { ruleId: string; text: string }
export interface ClaimAssessment {
  kind: ClaimKind;
  jurisdiction: Jurisdiction | null;
  state: ClaimState;
  /** Amounts are computed by code from confirmed facts only. */
  estimate: { kind?: 'receive' | 'max_liability'; amount: number; currency: 'EUR' | 'GBP' | 'USD' | 'INR'; note: string } | null;
  facts: { label: string; value: string }[];
  reasons: Basis[];
  missing: string[];
  deadlines: { label: string; date: string | null; note: string }[];
  evidenceToGather: string[];
  rulesVersion: string;
}
