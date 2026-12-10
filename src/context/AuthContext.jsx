
import React, {
  createContext,
  useContext,
  useEffect,
  useState
} from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [currentRole, setCurrentRole] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const applyUser = (user) => {
    setIsLoggedIn(true);
    setCurrentUser(user.username);
    setCurrentUserId(user.userId);
    setCurrentRole(user.role);
  };

  const clearUser = () => {
    setIsLoggedIn(false);
    setCurrentUser(null);
    setCurrentUserId(null);
    setCurrentRole(null);
  };

  // Check whether the backend session is still valid.
  useEffect(() => {
    let active = true;

    const checkSession = async () => {
      try {
        const response = await fetch('/api/auth/me', {
          credentials: 'include'
        });

        const data = await response.json();

        if (!active) return;

        if (response.ok && data.success && data.user) {
          applyUser(data.user);
        } else {
          clearUser();
        }
      } catch (error) {
        console.error('Session verification failed:', error);
        if (active) clearUser();
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    checkSession();

    return () => {
      active = false;
    };
  }, []);

  const login = async (username, password) => {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        return {
          success: false,
          message: data.message || 'Login failed.'
        };
      }

      applyUser(data.user);

      return {
        success: true,
        message: data.message || 'Login successful!'
      };
    } catch (error) {
      return {
        success: false,
        message: 'Unable to connect to the server.'
      };
    }
  };

  const signup = async (username, password) => {
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password })
      });

      const data = await response.json();

      return {
        success: response.ok && data.success,
        message: data.message || 'Signup failed.',
        userId: data.userId
      };
    } catch (error) {
      return {
        success: false,
        message: 'Unable to connect to the server.'
      };
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include'
      });
    } catch (error) {
      console.error('Logout request failed:', error);
    } finally {
      clearUser();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        isLoggedIn,
        currentUser,
        currentUserId,
        currentRole,
        isAdmin: currentRole === 'ADMIN',
        authLoading,
        login,
        signup,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
