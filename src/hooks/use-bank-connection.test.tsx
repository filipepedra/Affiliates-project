import { renderHook, act } from '@testing-library/react';
import { useBankConnection } from './use-bank-connection';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import axios from 'axios';

// Mock axios and toast
jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
  },
}));

// Create a test QueryClient
const createTestQueryClient = () => new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

// Test wrapper component
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>
    {children}
  </QueryClientProvider>
);

describe('useBankConnection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('createConsentDirectly correctly calls the server-side /api/consents/create endpoint', async () => {
    // We'll test the hook by verifying that the underlying function calls the API correctly
    // Since createConsentDirectly is an internal function, we'll verify it through the hook's behavior
    
    const mockResponse = {
      authorizationUrl: 'https://example.com/authorize',
      id: 'consent-123',
    };
    
    mockedAxios.post.mockResolvedValueOnce({ data: mockResponse });
    
    const { result } = renderHook(() => useBankConnection(), { wrapper });
    
    const connectParams = {
      cpf: '12345678900',
      institution: {
        value: 'bank-123',
        label: 'Test Bank',
        logo: 'https://example.com/logo.png',
      },
      permissions: ['ACCOUNTS_READ', 'TRANSACTIONS_READ'],
    };
    
    // Mock window.location.href
    const originalLocation = window.location;
    delete (window as any).location;
    (window as any).location = { href: '' };
    
    await act(async () => {
      result.current.connectBank(connectParams);
    });
    
    // Verify axios was called with the correct endpoint and parameters
    expect(mockedAxios.post).toHaveBeenCalledWith(
      '/api/consents/create',
      {
        cpf: '12345678900',
        brandId: 'bank-123',
        permissions: ['ACCOUNTS_READ', 'TRANSACTIONS_READ'],
      }
    );
    
    // Verify it redirects to the authorization URL
    expect(window.location.href).toBe('https://example.com/authorize');
    
    // Restore original window.location
    window.location = originalLocation;
  });

  it('handles errors correctly', async () => {
    const mockError = new Error('Network error');
    mockedAxios.post.mockRejectedValueOnce(mockError);
    
    const { result } = renderHook(() => useBankConnection(), { wrapper });
    
    const connectParams = {
      cpf: '12345678900',
      institution: {
        value: 'bank-123',
        label: 'Test Bank',
      },
      permissions: ['ACCOUNTS_READ'],
    };
    
    // Mock window.location.href
    const originalLocation = window.location;
    delete (window as any).location;
    (window as any).location = { href: '' };
    
    await act(async () => {
      result.current.connectBank(connectParams);
    });
    
    // Verify error handling
    expect(toast.error).toHaveBeenCalledWith(
      'A conexão com a instituição escolhida está temporariamente indisponível, tente novamente mais tarde.'
    );
    
    // Verify no redirect happened
    expect(window.location.href).toBe('');
    
    // Restore original window.location
    window.location = originalLocation;
  });

  it('sets isConnecting correctly during the operation', async () => {
    let resolvePromise: (value: any) => void;
    
    const mockPromise = new Promise(resolve => {
      resolvePromise = resolve;
    });
    
    mockedAxios.post.mockReturnValueOnce(mockPromise);
    
    const { result } = renderHook(() => useBankConnection(), { wrapper });
    
    // Initial state
    expect(result.current.isConnecting).toBe(false);
    
    const connectParams = {
      cpf: '12345678900',
      institution: {
        value: 'bank-123',
        label: 'Test Bank',
      },
      permissions: ['ACCOUNTS_READ'],
    };
    
    // Start the connection
    act(() => {
      result.current.connectBank(connectParams);
    });
    
    // Should be loading
    expect(result.current.isConnecting).toBe(true);
    
    // Complete the connection
    await act(async () => {
      resolvePromise!({
        data: {
          authorizationUrl: 'https://example.com/authorize',
          id: 'consent-123',
        },
      });
    });
    
    // Should be done loading
    expect(result.current.isConnecting).toBe(false);
  });

  it('exposes connectError when an error occurs', async () => {
    const mockError = new Error('Network error');
    mockedAxios.post.mockRejectedValueOnce(mockError);
    
    const { result } = renderHook(() => useBankConnection(), { wrapper });
    
    const connectParams = {
      cpf: '12345678900',
      institution: {
        value: 'bank-123',
        label: 'Test Bank',
      },
      permissions: ['ACCOUNTS_READ'],
    };
    
    await act(async () => {
      result.current.connectBank(connectParams);
    });
    
    // Should expose the error
    expect(result.current.connectError).toBe(mockError);
  });
});