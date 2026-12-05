package com.durgasarees.catalog;

import android.accounts.AbstractAccountAuthenticator;
import android.accounts.Account;
import android.accounts.AccountAuthenticatorResponse;
import android.accounts.AccountManager;
import android.accounts.NetworkErrorException;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.IBinder;

public class DurgaAccountService extends Service {
    private Authenticator mAuthenticator;

    @Override
    public void onCreate() {
        super.onCreate();
        mAuthenticator = new Authenticator(this);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return mAuthenticator.getIBinder();
    }

    public static class Authenticator extends AbstractAccountAuthenticator {
        private final Context mContext;

        public Authenticator(Context context) {
            super(context);
            this.mContext = context.getApplicationContext();
        }

        @Override
        public Bundle editProperties(AccountAuthenticatorResponse response, String accountType) {
            Intent intent = new Intent(mContext, MainActivity.class);
            intent.putExtra(AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE, response);
            Bundle bundle = new Bundle();
            bundle.putParcelable(AccountManager.KEY_INTENT, intent);
            return bundle;
        }

        @Override
        public Bundle addAccount(AccountAuthenticatorResponse response, String accountType, String authTokenType, String[] requiredFeatures, Bundle options) throws NetworkErrorException {
            try {
                android.content.SharedPreferences sp = mContext.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
                if (sp.getBoolean("is_super_admin", false)) {
                    NativeContactsPlugin.ensureDurgaAccount(mContext);
                    Bundle res = new Bundle();
                    res.putString(AccountManager.KEY_ACCOUNT_NAME, NativeContactsPlugin.ACCOUNT_NAME);
                    res.putString(AccountManager.KEY_ACCOUNT_TYPE, NativeContactsPlugin.ACCOUNT_TYPE);
                    return res;
                }
            } catch (Throwable ignored) {}
            Intent intent = new Intent(mContext, MainActivity.class);
            intent.putExtra("open_contact_sync", true);
            intent.putExtra(AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE, response);
            Bundle bundle = new Bundle();
            bundle.putParcelable(AccountManager.KEY_INTENT, intent);
            return bundle;
        }

        @Override
        public Bundle confirmCredentials(AccountAuthenticatorResponse response, Account account, Bundle options) throws NetworkErrorException {
            return null;
        }

        @Override
        public Bundle getAuthToken(AccountAuthenticatorResponse response, Account account, String authTokenType, Bundle options) throws NetworkErrorException {
            return null;
        }

        @Override
        public String getAuthTokenLabel(String authTokenType) {
            return null;
        }

        @Override
        public Bundle updateCredentials(AccountAuthenticatorResponse response, Account account, String authTokenType, Bundle options) throws NetworkErrorException {
            return null;
        }

        @Override
        public Bundle hasFeatures(AccountAuthenticatorResponse response, Account account, String[] features) throws NetworkErrorException {
            Bundle result = new Bundle();
            result.putBoolean(AccountManager.KEY_BOOLEAN_RESULT, false);
            return result;
        }
    }
}

