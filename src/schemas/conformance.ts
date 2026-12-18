export interface CatalogDifference {
  resource: string;
  property: string;
  kind: 'type' | 'enum-casing' | 'strict-enum' | 'nullable-boolean';
  reason: string;
}

export const intentionalCatalogDifferences: CatalogDifference[] = [
  {
    resource: 'Registry',
    property: 'ValueType',
    kind: 'enum-casing',
    reason: 'The PSDscResources compiler accepts Dword and Qword; the catalog preserves the documented builder spelling.',
  },
  {
    resource: 'ScheduledTask',
    property: 'ScheduleType',
    kind: 'enum-casing',
    reason: 'ComputerManagementDsc accepts the catalog spelling case-insensitively.',
  },
  {
    resource: 'ScheduledTask',
    property: 'StartTime',
    kind: 'type',
    reason: 'The editor uses an ISO-like string that PowerShell converts to the module DateTime property.',
  },
  {
    resource: 'Firewall',
    property: 'Profile',
    kind: 'strict-enum',
    reason: 'The catalog limits the free-form array to the supported Windows Firewall profile names.',
  },
  {
    resource: 'ScheduledTask',
    property: 'DaysOfWeek',
    kind: 'strict-enum',
    reason: 'The catalog exposes the seven scheduler-supported day names instead of accepting arbitrary strings.',
  },
  {
    resource: 'AuditPolicySubcategory',
    property: 'Name',
    kind: 'strict-enum',
    reason: 'The catalog limits the module key to the audited Windows policy subcategory list.',
  },
  {
    resource: 'nxUser',
    property: 'Disabled',
    kind: 'nullable-boolean',
    reason: 'nxtools accepts a nullable boolean; the editor exposes only an explicit boolean value.',
  },
  {
    resource: 'nxService',
    property: 'Enabled',
    kind: 'nullable-boolean',
    reason: 'nxtools accepts a nullable boolean; the editor exposes only an explicit boolean value.',
  },
];

