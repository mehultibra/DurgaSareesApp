package com.durgasarees.catalog;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Service;
import android.content.AbstractThreadedSyncAdapter;
import android.content.ContentProviderClient;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.SyncResult;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.IBinder;
import android.provider.ContactsContract;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GetTokenResult;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

public class DurgaSyncService extends Service {
    private static final Object sSyncAdapterLock = new Object();
    private static SyncAdapter sSyncAdapter = null;

    @Override
    public void onCreate() {
        super.onCreate();
        synchronized (sSyncAdapterLock) {
            if (sSyncAdapter == null) {
                sSyncAdapter = new SyncAdapter(getApplicationContext(), true);
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return sSyncAdapter.getSyncAdapterBinder();
    }

    public static class SyncAdapter extends AbstractThreadedSyncAdapter {
        private static final String FIRESTORE_META_BASE = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingMeta/";

        public SyncAdapter(Context context, boolean autoInitialize) {
            super(context, autoInitialize);
        }

        private JSONObject fetchFirestoreDoc(String docId, String idToken) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(FIRESTORE_META_BASE + docId);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                if (idToken != null && !idToken.isEmpty()) {
                    conn.setRequestProperty("Authorization", "Bearer " + idToken);
                }
                if (conn.getResponseCode() != 200) return null;
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
                return new JSONObject(sb.toString());
            } catch (Throwable ignored) {
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        @Override
        public void onPerformSync(Account account, Bundle extras, String authority, ContentProviderClient provider, SyncResult syncResult) {
            try {
                Context ctx = getContext();
                if (ctx == null) return;

                if (ctx.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED
                        || ctx.checkSelfPermission(Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                    if (syncResult != null && syncResult.stats != null) syncResult.stats.numAuthExceptions++;
                    return;
                }

                SharedPreferences sp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
                if (!sp.getBoolean("is_super_admin", false)) {
                    return;
                }

                // Respect user account removal: never recreate Durga Sarees ERP if removed from Android Settings
                Account[] accts = AccountManager.get(ctx).getAccountsByType(NativeContactsPlugin.ACCOUNT_TYPE);
                if (accts == null || accts.length == 0) {
                    return;
                }
                NativeContactsPlugin.ensureDurgaAccount(ctx);

                FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
                if (user == null) {
                    if (syncResult != null && syncResult.stats != null) syncResult.stats.numAuthExceptions++;
                    return;
                }
                GetTokenResult tokRes = Tasks.await(user.getIdToken(false), 15, TimeUnit.SECONDS);
                String idToken = (tokRes != null) ? tokRes.getToken() : null;
                if (idToken == null || idToken.isEmpty()) {
                    if (syncResult != null && syncResult.stats != null) syncResult.stats.numAuthExceptions++;
                    return;
                }

                JSONObject dashDoc = fetchFirestoreDoc("dashboard", idToken);
                if (dashDoc == null || !dashDoc.has("fields")) return;
                JSONObject dFields = dashDoc.optJSONObject("fields");
                JSONObject chunkObj = dFields != null ? dFields.optJSONObject("dirChunkCount") : null;
                int chunkCount = chunkObj != null ? chunkObj.optInt("integerValue", 0) : 0;
                if (chunkCount <= 0) return;

                JSONArray cloudItems = new JSONArray();
                for (int ci = 0; ci < chunkCount; ci++) {
                    JSONObject chunkDoc = fetchFirestoreDoc("dir_chunk_" + ci, idToken);
                    if (chunkDoc == null) continue;
                    JSONObject fields = chunkDoc.optJSONObject("fields");
                    if (fields == null) continue;
                    JSONObject itemsJsonObj = fields.optJSONObject("itemsJson");
                    String jsonStr = itemsJsonObj != null ? itemsJsonObj.optString("stringValue", "") : "";
                    if (jsonStr.isEmpty()) continue;

                    JSONArray arr = new JSONArray(jsonStr);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject c = arr.optJSONObject(i);
                        if (c == null) continue;
                        JSONArray phonesArr = new JSONArray();
                        JSONArray cp = c.optJSONArray("cleanPhones");
                        if (cp != null) {
                            for (int pi = 0; pi < cp.length(); pi++) {
                                String p10 = cp.optString(pi, "").replaceAll("\\D", "");
                                if (p10.length() >= 10) phonesArr.put(p10.substring(p10.length() - 10));
                            }
                        }
                        String singleP = c.optString("p", "").replaceAll("\\D", "");
                        if (phonesArr.length() == 0 && singleP.length() >= 10) {
                            phonesArr.put(singleP.substring(singleP.length() - 10));
                        }
                        if (phonesArr.length() == 0) continue;

                        boolean isAg = "agent".equalsIgnoreCase(c.optString("role", "")) || c.optBoolean("isAgent", false) || "12".equals(c.optString("atype", ""));
                        String name = c.optString("n", c.optString("name", "")).trim();
                        if (name.isEmpty()) continue;
                        String st = c.optString("ct", c.optString("station", "")).trim();
                        String ag = c.optString("ag", c.optString("agent", "")).trim();
                        String dispName = (isAg ? "\u2605 Agent: " : "") + name + (!st.isEmpty() ? " [" + st + "]" : "") + (!ag.isEmpty() && !isAg ? " (Ag: " + ag + ")" : "");

                        JSONObject item = new JSONObject();
                        item.put("name", dispName);
                        item.put("org", isAg ? "Agent / Broker" : name);
                        item.put("phones", phonesArr);
                        item.put("isAgent", isAg);
                        cloudItems.put(item);
                    }
                }

                if (cloudItems.length() > 0) {
                    NativeContactsPlugin.SyncOutcome out = NativeContactsPlugin.syncContactsList(ctx, cloudItems);
                    if (syncResult != null && syncResult.stats != null) {
                        syncResult.stats.numInserts += out.added;
                        syncResult.stats.numUpdates += out.updated;
                        syncResult.stats.numEntries += out.existingCount;
                    }
                }

                // Clear DIRTY flag and purge DELETED tombstones in our dedicated ERP account so SyncManager does not loop
                try {
                    Uri rawSyncUri = ContactsContract.RawContacts.CONTENT_URI.buildUpon()
                        .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                        .build();
                    ContentValues cleanCv = new ContentValues();
                    cleanCv.put(ContactsContract.RawContacts.DIRTY, 0);
                    ctx.getContentResolver().update(
                        rawSyncUri,
                        cleanCv,
                        ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DIRTY + " = 1 AND " + ContactsContract.RawContacts.DELETED + " = 0",
                        new String[]{ NativeContactsPlugin.ACCOUNT_TYPE }
                    );
                    ctx.getContentResolver().delete(
                        rawSyncUri,
                        ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 1",
                        new String[]{ NativeContactsPlugin.ACCOUNT_TYPE }
                    );
                } catch (Throwable ignored) {}
            } catch (Throwable t) {
                android.util.Log.w("DurgaSyncService", "Cloud contact sync error: " + t.getMessage());
            }
        }
    }
}
