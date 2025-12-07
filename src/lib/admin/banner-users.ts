export type AdminBannerUserConsentGroup = {
  institutionLabel: string;
  institutionNames: string[];
  accountTypes: string[];
  rejectedConsentsCount: number;
  lastRejectedAt: string;
  consentIds: string[];
};

export type AdminBannerUserRecord = {
  userId: string;
  email: string;
  name: string | null;
  lastRejectedAt: string;
  totalRejectedConsents: number;
  consentGroups: AdminBannerUserConsentGroup[];
};

export const formatInstitutionLabel = (names: string[]) => {
  if (!names.length) {
    return "Instituição";
  }

  if (names.length === 1) {
    return names[0];
  }

  if (names.length === 2) {
    return `${names[0]} e ${names[1]}`;
  }

  const [first, second, ...rest] = names;
  return `${first}, ${second} e mais ${rest.length}`;
};
