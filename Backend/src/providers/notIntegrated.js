// Placeholder for suppliers whose sandbox documents have not been received yet (Sabre, Travelport,
// TBO, Riya, Travel Boutique, Expedia, Careem). They appear in the admin registry so commercial and
// onboarding work can proceed, but never return inventory until a real adapter is added.
export const notIntegrated = {
  configured: () => false,
}
