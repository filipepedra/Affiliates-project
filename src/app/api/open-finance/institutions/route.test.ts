import { GET } from './route';
import { NextRequest } from 'next/server';

// Mock the Open Finance API
jest.mock('@/open-finance/api');
import { getAvailableInstitutions } from '@/open-finance/api';

describe('GET /api/open-finance/institutions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Mock the environment variables
    process.env.CELCOIN_RP_CLIENT_ID = 'test-client-id';
    process.env.CELCOIN_RP_CLIENT_SECRET = 'test-client-secret';
    process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT = 'https://test-consent-url.com';
    process.env.ONBOARD_API_URL = 'https://test-onboard-url.com';
  });

  it('returns a list of institutions on success', async () => {
    const mockInstitutions = [
      {
        AuthorisationServerId: 'bank-1',
        CustomerFriendlyName: 'Test Bank 1',
        CustomerFriendlyLogoUri: 'https://example.com/logo1.png',
        CustomerFriendlyDescription: 'A test bank',
        isFavorite: false,
        id: 'bank1',
      },
      {
        AuthorisationServerId: 'bank-2',
        CustomerFriendlyName: 'Test Bank 2',
        CustomerFriendlyLogoUri: 'https://example.com/logo2.png',
        CustomerFriendlyDescription: 'Another test bank',
        isFavorite: true,
        id: 'bank2',
      },
    ];
    (getAvailableInstitutions as jest.Mock).mockResolvedValue(mockInstitutions);

    const request = new NextRequest('http://localhost/api/open-finance/institutions', {
      method: 'GET',
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(mockInstitutions);
    expect(getAvailableInstitutions).toHaveBeenCalled();
  });

  it('returns a 500 error if Celcoin credentials are not configured', async () => {
    // Clear the environment variables
    delete process.env.CELCOIN_RP_CLIENT_ID;
    delete process.env.CELCOIN_RP_CLIENT_SECRET;

    const request = new NextRequest('http://localhost/api/open-finance/institutions', {
      method: 'GET',
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Server configuration error');
    expect(data.message).toBe('Celcoin credentials are not properly configured');
    expect(getAvailableInstitutions).not.toHaveBeenCalled();
  });

  it('returns a 500 error if API configuration is missing', async () => {
    // Clear the API configuration
    delete process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT;
    delete process.env.ONBOARD_API_URL;

    const request = new NextRequest('http://localhost/api/open-finance/institutions', {
      method: 'GET',
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Server configuration error');
    expect(data.message).toBe('API endpoints are not properly configured');
    expect(getAvailableInstitutions).not.toHaveBeenCalled();
  });

  it('returns a 500 error if an exception occurs', async () => {
    const mockError = new Error('API connection failed');
    (getAvailableInstitutions as jest.Mock).mockRejectedValue(mockError);

    const request = new NextRequest('http://localhost/api/open-finance/institutions', {
      method: 'GET',
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Failed to fetch institutions');
    expect(data.message).toBe('API connection failed');
    expect(getAvailableInstitutions).toHaveBeenCalled();
  });
});