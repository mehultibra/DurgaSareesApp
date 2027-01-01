package com.durgasarees.catalog;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.content.ContentProviderOperation;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.ContactsContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@CapacitorPlugin(
    name = "NativeContacts",
    permissions = {
        @Permission(strings = { Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS }, alias = "contacts")
    }
)
public class NativeContactsPlugin extends Plugin {
    public static final String ACCOUNT_TYPE = "com.durgasarees.catalog";
    public static final String ACCOUNT_NAME = "Durga Sarees ERP";
    private static volatile boolean sLegacyCleaned = false;
    private static volatile boolean sErpBackfilled = false;
    private static volatile int sUngroupedVisible = -1;
    private static volatile String sLastSetupError = null;
    private static volatile String sLastBatchError = null;

    @Override
    public void load() {
        super.load();
    }

    private static boolean applyNonBackrefOpsSafely(Context ctx, ArrayList<ContentProviderOperation> ops) {
        if (ctx == null || ops == null || ops.isEmpty()) return true;
        try {
            ctx.getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
            return true;
        } catch (Throwable t1) {
            boolean allOk = true;
            for (ContentProviderOperation singleOp : ops) {
                ArrayList<ContentProviderOperation> singleList = new ArrayList<>(1);
                singleList.add(singleOp);
                try {
                    ctx.getContentResolver().applyBatch(ContactsContract.AUTHORITY, singleList);
                } catch (Throwable t2) {
                    allOk = false;
                    sLastBatchError = t2.getMessage();
                    android.util.Log.e("NativeContacts", "Single op failed on ERP account: " + t2.getMessage(), t2);
                }
            }
            if (allOk) sLastBatchError = null;
            return allOk;
        }
    }

    private static int applyContactOpsSafely(Context ctx, ArrayList<ContentProviderOperation> ops, int newContactsInBatch) {
        if (ctx == null || ops == null || ops.isEmpty()) return 0;
        try {
            ctx.getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
            return newContactsInBatch;
        } catch (Throwable t1) {
            sLastBatchError = t1.getMessage();
            android.util.Log.e("NativeContacts", "applyBatch failed on ERP account: " + t1.getMessage(), t1);
            return -1;
        }
    }

    public static class AccountInfo {
        public final String accountName;
        public final String accountType;
        public final long groupId;

        AccountInfo(String accountName, String accountType, long groupId) {
            this.accountName = accountName;
            this.accountType = accountType;
            this.groupId = groupId;
        }
    }

    public static class SyncOutcome {
        public int totalReceived;
        public int added;
        public int updated;
        public int existingCount;
        public int cleanedLegacy;
        public int skippedPersonal;
        public long groupId;
        public int ungroupedVisible;
        public String accountUsed;
        public String lastError;
    }

    public static synchronized AccountInfo ensureDurgaAccount(Context ctx) {
        String targetName = ACCOUNT_NAME;
        String targetType = ACCOUNT_TYPE;
        sLastSetupError = null;
        if (ctx == null) return new AccountInfo(targetName, targetType, -1);

        try {
            AccountManager am = AccountManager.get(ctx);
            Account erpAccount = new Account(ACCOUNT_NAME, ACCOUNT_TYPE);
            try {
                am.addAccountExplicitly(erpAccount, null, null);
                ContentResolver.setIsSyncable(erpAccount, ContactsContract.AUTHORITY, 1);
                ContentResolver.setSyncAutomatically(erpAccount, ContactsContract.AUTHORITY, true);
                ContentResolver.addPeriodicSync(erpAccount, ContactsContract.AUTHORITY, Bundle.EMPTY, 6 * 3600L);
            } catch (Throwable ignored) {}

            long groupId = -1;
            Uri settingsUri = ContactsContract.Settings.CONTENT_URI.buildUpon()
                .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                .build();
            String sSel = ContactsContract.Settings.ACCOUNT_NAME + " = ? AND " + ContactsContract.Settings.ACCOUNT_TYPE + " = ?";
            String[] sArgs = new String[]{ targetName, targetType };
            try {
                boolean hasRow = false;
                Cursor sc = null;
                try {
                    sc = ctx.getContentResolver().query(
                        settingsUri,
                        new String[]{ ContactsContract.Settings.UNGROUPED_VISIBLE },
                        sSel,
                        sArgs,
                        null
                    );
                    if (sc != null && sc.moveToFirst()) {
                        hasRow = true;
                        sUngroupedVisible = sc.getInt(0);
                    }
                } finally {
                    if (sc != null) try { sc.close(); } catch (Throwable ignored) {}
                }
                if (hasRow) {
                    ContentValues updCv = new ContentValues();
                    updCv.put(ContactsContract.Settings.UNGROUPED_VISIBLE, 1);
                    updCv.put(ContactsContract.Settings.SHOULD_SYNC, 1);
                    ctx.getContentResolver().update(settingsUri, updCv, sSel, sArgs);
                    sUngroupedVisible = 1;
                } else {
                    ContentValues insCv = new ContentValues();
                    insCv.put(ContactsContract.Settings.ACCOUNT_NAME, targetName);
                    insCv.put(ContactsContract.Settings.ACCOUNT_TYPE, targetType);
                    insCv.put(ContactsContract.Settings.UNGROUPED_VISIBLE, 1);
                    insCv.put(ContactsContract.Settings.SHOULD_SYNC, 1);
                    ctx.getContentResolver().insert(settingsUri, insCv);
                    sUngroupedVisible = 1;
                }
            } catch (Throwable st) {
                sLastSetupError = "Settings: " + st.getMessage();
            }

            // Ensure a visible "Durga Sarees ERP" Contact Group exists in our dedicated account
            Cursor gc = null;
            try {
                gc = ctx.getContentResolver().query(
                    ContactsContract.Groups.CONTENT_URI,
                    new String[]{ ContactsContract.Groups._ID },
                    ContactsContract.Groups.ACCOUNT_NAME + " = ? AND " +
                    ContactsContract.Groups.ACCOUNT_TYPE + " = ? AND " +
                    ContactsContract.Groups.DELETED + " = 0",
                    new String[]{ targetName, targetType },
                    ContactsContract.Groups._ID + " ASC"
                );
                if (gc != null && gc.moveToFirst()) {
                    groupId = gc.getLong(0);
                    if (groupId > 0) {
                        Uri gUpdUri = ContentUris.withAppendedId(ContactsContract.Groups.CONTENT_URI, groupId).buildUpon()
                            .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                            .build();
                        ContentValues gUpd = new ContentValues();
                        gUpd.put(ContactsContract.Groups.GROUP_VISIBLE, 1);
                        gUpd.put(ContactsContract.Groups.AUTO_ADD, 1);
                        gUpd.put(ContactsContract.Groups.SHOULD_SYNC, 1);
                        gUpd.put(ContactsContract.Groups.SOURCE_ID, "ds_erp_group");
                        ctx.getContentResolver().update(gUpdUri, gUpd, null, null);
                    }
                }
            } catch (Throwable gt) {
                sLastSetupError = (sLastSetupError != null ? sLastSetupError + "; " : "") + "GroupQ: " + gt.getMessage();
            } finally {
                if (gc != null) try { gc.close(); } catch (Throwable ignored) {}
            }

            if (groupId <= 0) {
                try {
                    ContentValues gv = new ContentValues();
                    gv.put(ContactsContract.Groups.ACCOUNT_NAME, targetName);
                    gv.put(ContactsContract.Groups.ACCOUNT_TYPE, targetType);
                    gv.put(ContactsContract.Groups.TITLE, ACCOUNT_NAME);
                    gv.put(ContactsContract.Groups.SOURCE_ID, "ds_erp_group");
                    gv.put(ContactsContract.Groups.GROUP_VISIBLE, 1);
                    gv.put(ContactsContract.Groups.AUTO_ADD, 1);
                    gv.put(ContactsContract.Groups.SHOULD_SYNC, 1);
                    Uri gUri = ContactsContract.Groups.CONTENT_URI.buildUpon()
                        .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                        .build();
                    Uri insUri = ctx.getContentResolver().insert(gUri, gv);
                    if (insUri != null) groupId = ContentUris.parseId(insUri);
                } catch (Throwable gi) {
                    sLastSetupError = (sLastSetupError != null ? sLastSetupError + "; " : "") + "GroupI: " + gi.getMessage();
                }
            }

            return new AccountInfo(targetName, targetType, groupId);
        } catch (Throwable ignored) {
            return new AccountInfo(targetName, targetType, -1);
        }
    }

    /**
     * Permanently disabled: personal Google/Phone/SIM contacts must never be queried for deletion or deleted.
     */
    private static int cleanLegacyErpContacts(Context ctx) {
        return 0;
    }

    private static int countErpRawContacts(Context ctx) {
        int count = 0;
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID },
                ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 0",
                new String[]{ ACCOUNT_TYPE },
                null
            );
            if (c != null) count = c.getCount();
        } catch (Throwable ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignored) {}
        }
        return count;
    }

    private static int countVisibleErpContacts(Context ctx) {
        int visible = 0;
        Set<Long> rawIds = new HashSet<>();
        Cursor rc = null;
        try {
            rc = ctx.getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID },
                ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 0",
                new String[]{ ACCOUNT_TYPE },
                null
            );
            if (rc != null) {
                int idIdx = rc.getColumnIndex(ContactsContract.RawContacts._ID);
                while (rc.moveToNext()) rawIds.add(rc.getLong(idIdx));
            }
        } catch (Throwable ignored) {
        } finally {
            if (rc != null) try { rc.close(); } catch (Throwable ignored) {}
        }
        if (rawIds.isEmpty()) return 0;

        Cursor dc = null;
        try {
            dc = ctx.getContentResolver().query(
                ContactsContract.Data.CONTENT_URI,
                new String[]{ ContactsContract.Data.RAW_CONTACT_ID, ContactsContract.Contacts.IN_VISIBLE_GROUP },
                ContactsContract.Data.MIMETYPE + " = ?",
                new String[]{ ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE },
                null
            );
            if (dc != null) {
                int rIdx = dc.getColumnIndex(ContactsContract.Data.RAW_CONTACT_ID);
                int vIdx = dc.getColumnIndex(ContactsContract.Contacts.IN_VISIBLE_GROUP);
                while (dc.moveToNext()) {
                    if (rawIds.contains(dc.getLong(rIdx)) && vIdx >= 0 && dc.getInt(vIdx) == 1) {
                        visible++;
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (dc != null) try { dc.close(); } catch (Throwable ignored) {}
        }
        return visible;
    }

    public static synchronized SyncOutcome syncContactsList(Context ctx, JSONArray items) {
        SyncOutcome out = new SyncOutcome();
        if (ctx == null || items == null) return out;
        out.totalReceived = items.length();
        sLastBatchError = null;

        // 1. Ensure dedicated "Durga Sarees ERP" account exists and get visible group
        AccountInfo acctInfo = ensureDurgaAccount(ctx);
        String targetAccountName = acctInfo.accountName;
        String targetAccountType = acctInfo.accountType;
        long groupId = acctInfo.groupId;

        // 2. Keep user's Google & local Phone storage strictly read-only (never auto-delete legacy rows)
        android.content.SharedPreferences sp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
        if (!sLegacyCleaned && !sp.getBoolean("erp_legacy_phone_cleaned_v1", false)) {
            sLegacyCleaned = true;
            sp.edit().putBoolean("erp_legacy_phone_cleaned_v1", true).apply();
        }

        // 3. Preserve any contacts manually deleted by user in Phone Contacts (record deleted tombstones & purge them)
        Set<String> userDeletedPhones = new HashSet<>();
        try {
            Set<String> savedDel = sp.getStringSet("erp_user_deleted_phones", null);
            if (savedDel != null) userDeletedPhones.addAll(savedDel);
        } catch (Throwable ignored) {}

        Set<Long> tombstonedErpRawIds = new HashSet<>();
        Cursor tc = null;
        try {
            tc = ctx.getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID },
                ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 1",
                new String[]{ targetAccountType },
                null
            );
            if (tc != null) {
                int idIdx = tc.getColumnIndex(ContactsContract.RawContacts._ID);
                while (tc.moveToNext()) tombstonedErpRawIds.add(tc.getLong(idIdx));
            }
        } catch (Throwable ignored) {
        } finally {
            if (tc != null) try { tc.close(); } catch (Throwable ignored) {}
        }

        // Map existing contacts inside the dedicated ERP account AND collect numbers already in personal contacts
        Map<String, Long> existingPhoneToRawId = new HashMap<>();
        Map<Long, Set<String>> rawIdToExistingNumbers = new HashMap<>();
        Map<Long, String> rawIdToDisplayName = new HashMap<>();
        Set<Long> erpRawIds = new java.util.LinkedHashSet<>();
        Set<Long> personalRawIds = new HashSet<>();
        Set<String> personalSavedPhones = new HashSet<>();

        Cursor rc = null;
        try {
            rc = ctx.getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID, ContactsContract.RawContacts.ACCOUNT_TYPE },
                ContactsContract.RawContacts.DELETED + " = 0",
                null,
                ContactsContract.RawContacts._ID + " ASC"
            );
            if (rc != null) {
                int rIdIdx = rc.getColumnIndex(ContactsContract.RawContacts._ID);
                int rTypeIdx = rc.getColumnIndex(ContactsContract.RawContacts.ACCOUNT_TYPE);
                while (rc.moveToNext()) {
                    long rid = rc.getLong(rIdIdx);
                    String aType = rTypeIdx >= 0 ? rc.getString(rTypeIdx) : null;
                    if (targetAccountType.equals(aType)) {
                        erpRawIds.add(rid);
                    } else {
                        String lowerType = aType != null ? aType.toLowerCase(java.util.Locale.US) : "";
                        boolean isMessengerCache = lowerType.contains("whatsapp") || lowerType.contains("telegram")
                            || lowerType.contains("signal") || lowerType.contains("viber")
                            || lowerType.contains("imo") || lowerType.contains("snapchat")
                            || lowerType.contains("instagram") || lowerType.contains("facebook")
                            || lowerType.contains("truecaller");
                        if (!isMessengerCache) {
                            personalRawIds.add(rid);
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (rc != null) try { rc.close(); } catch (Throwable ignored) {}
        }

        java.util.LinkedHashMap<Long, Set<String>> rawPhonesMap = new java.util.LinkedHashMap<>();
        Map<Long, Map<String, List<Long>>> erpRawPhoneDataIds = new HashMap<>();
        for (Long rid : erpRawIds) {
            rawPhonesMap.put(rid, new HashSet<>());
            erpRawPhoneDataIds.put(rid, new HashMap<>());
        }

        Cursor cursor = null;
        try {
            cursor = ctx.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone._ID,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID
                },
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID + " ASC"
            );
            if (cursor != null) {
                int dataIdIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone._ID);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int rawIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID);
                while (cursor.moveToNext()) {
                    long rawId = cursor.getLong(rawIdx);
                    boolean isTombstone = tombstonedErpRawIds.contains(rawId);
                    boolean isErpRaw = erpRawIds.contains(rawId);
                    boolean isPersonalRaw = personalRawIds.contains(rawId);
                    if (!isErpRaw && !isPersonalRaw && !isTombstone) continue;
                    String num = cursor.getString(numIdx);
                    if (num != null) {
                        String clean10 = num.replaceAll("\\D", "");
                        if (clean10.length() >= 10) {
                            clean10 = clean10.substring(clean10.length() - 10);
                            if (isTombstone) {
                                userDeletedPhones.add(clean10);
                            } else if (isErpRaw) {
                                Set<String> set = rawPhonesMap.get(rawId);
                                if (set != null) set.add(clean10);
                                if (dataIdIdx >= 0) {
                                    long dataId = cursor.getLong(dataIdIdx);
                                    Map<String, List<Long>> pMap = erpRawPhoneDataIds.get(rawId);
                                    if (pMap != null) {
                                        List<Long> idList = pMap.get(clean10);
                                        if (idList == null) {
                                            idList = new ArrayList<>(2);
                                            pMap.put(clean10, idList);
                                        }
                                        idList.add(dataId);
                                    }
                                }
                            } else if (isPersonalRaw) {
                                personalSavedPhones.add(clean10);
                            }
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (cursor != null) try { cursor.close(); } catch (Throwable ignored) {}
        }

        if (!tombstonedErpRawIds.isEmpty()) {
            try {
                sp.edit().putStringSet("erp_user_deleted_phones", new HashSet<>(userDeletedPhones)).apply();
            } catch (Throwable ignored) {}
        }

        // Also query current display names and organization companies of existing ERP raw contacts
        Map<Long, String> rawIdToOrg = new HashMap<>();
        Cursor nc = null;
        try {
            nc = ctx.getContentResolver().query(
                ContactsContract.Data.CONTENT_URI,
                new String[]{
                    ContactsContract.Data.RAW_CONTACT_ID,
                    ContactsContract.Data.MIMETYPE,
                    ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Organization.COMPANY
                },
                ContactsContract.Data.MIMETYPE + " IN (?, ?)",
                new String[]{
                    ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE,
                    ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE
                },
                null
            );
            if (nc != null) {
                int rIdx = nc.getColumnIndex(ContactsContract.Data.RAW_CONTACT_ID);
                int mIdx = nc.getColumnIndex(ContactsContract.Data.MIMETYPE);
                int nIdx = nc.getColumnIndex(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME);
                int oIdx = nc.getColumnIndex(ContactsContract.CommonDataKinds.Organization.COMPANY);
                while (nc.moveToNext()) {
                    long rid = nc.getLong(rIdx);
                    if (!erpRawIds.contains(rid)) continue;
                    String mime = nc.getString(mIdx);
                    if (ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE.equals(mime)) {
                        String dName = nIdx >= 0 ? nc.getString(nIdx) : null;
                        if (dName != null) rawIdToDisplayName.put(rid, dName);
                    } else if (ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE.equals(mime)) {
                        String orgName = oIdx >= 0 ? nc.getString(oIdx) : null;
                        if (orgName != null) rawIdToOrg.put(rid, orgName);
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (nc != null) try { nc.close(); } catch (Throwable ignored) {}
        }

        Set<Long> duplicateRawIds = new HashSet<>(tombstonedErpRawIds);
        List<Long> stalePhoneDataIdsToDelete = new ArrayList<>();
        for (Map.Entry<Long, Set<String>> entry : rawPhonesMap.entrySet()) {
            long rawId = entry.getKey();
            Set<String> phonesSet = entry.getValue();
            Set<String> uncoveredNonPersonal = new HashSet<>();
            Set<String> staleOnThisRow = new HashSet<>();
            for (String p10 : phonesSet) {
                if (!personalSavedPhones.contains(p10) && !existingPhoneToRawId.containsKey(p10)) {
                    uncoveredNonPersonal.add(p10);
                } else {
                    staleOnThisRow.add(p10);
                }
            }
            if (phonesSet.isEmpty() || uncoveredNonPersonal.isEmpty()) {
                // Remove ghost empty rows or ERP contacts whose numbers are all personal or already covered by an earlier ERP row
                duplicateRawIds.add(rawId);
            } else {
                // Keep this ERP contact for uncovered non-personal numbers, and strip only stale personal/duplicate phone Data rows on it
                if (!staleOnThisRow.isEmpty()) {
                    Map<String, List<Long>> pMap = erpRawPhoneDataIds.get(rawId);
                    if (pMap != null) {
                        for (String staleP : staleOnThisRow) {
                            List<Long> ids = pMap.get(staleP);
                            if (ids != null) stalePhoneDataIdsToDelete.addAll(ids);
                        }
                    }
                }
                rawIdToExistingNumbers.put(rawId, new HashSet<>(uncoveredNonPersonal));
                for (String p10 : uncoveredNonPersonal) existingPhoneToRawId.put(p10, rawId);
            }
        }

        Uri rawUriWithSync = ContactsContract.RawContacts.CONTENT_URI.buildUpon()
            .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_NAME, targetAccountName)
            .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_TYPE, targetAccountType)
            .build();
        Uri dataUriWithSync = ContactsContract.Data.CONTENT_URI.buildUpon()
            .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
            .build();

        // Remove only stale/personal duplicate Phone Data rows inside kept ERP raw contacts
        if (!stalePhoneDataIdsToDelete.isEmpty()) {
            ArrayList<ContentProviderOperation> staleOps = new ArrayList<>();
            for (Long dataRowId : stalePhoneDataIdsToDelete) {
                staleOps.add(ContentProviderOperation.newDelete(dataUriWithSync)
                    .withSelection(ContactsContract.Data._ID + " = ?", new String[]{ String.valueOf(dataRowId) })
                    .build());
                if (staleOps.size() >= 100) {
                    applyNonBackrefOpsSafely(ctx, staleOps);
                    staleOps.clear();
                }
            }
            if (!staleOps.isEmpty()) {
                applyNonBackrefOpsSafely(ctx, staleOps);
            }
        }

        // Remove duplicate / empty / user-deleted contacts inside ERP account using explicit syncadapter account params
        if (!duplicateRawIds.isEmpty()) {
            ArrayList<ContentProviderOperation> dupOps = new ArrayList<>();
            Uri delRawUri = ContactsContract.RawContacts.CONTENT_URI.buildUpon()
                .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_NAME, targetAccountName)
                .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_TYPE, targetAccountType)
                .build();
            for (Long dupId : duplicateRawIds) {
                dupOps.add(ContentProviderOperation.newDelete(delRawUri)
                    .withSelection(ContactsContract.RawContacts._ID + " = ?", new String[]{ String.valueOf(dupId) })
                    .build());
                if (dupOps.size() >= 100) {
                    applyNonBackrefOpsSafely(ctx, dupOps);
                    dupOps.clear();
                }
            }
            if (!dupOps.isEmpty()) {
                applyNonBackrefOpsSafely(ctx, dupOps);
            }
        }

        // One-time backfill: ensure existing ERP contacts belong to the visible ERP group
        if (!sErpBackfilled && groupId > 0 && !erpRawIds.isEmpty()) {
            Set<Long> inGroupRawIds = new HashSet<>();
            Cursor gc2 = null;
            try {
                gc2 = ctx.getContentResolver().query(
                    ContactsContract.Data.CONTENT_URI,
                    new String[]{ ContactsContract.Data.RAW_CONTACT_ID },
                    ContactsContract.Data.MIMETYPE + " = ? AND " + ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID + " = ?",
                    new String[]{ ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE, String.valueOf(groupId) },
                    null
                );
                if (gc2 != null) {
                    int gRawIdx = gc2.getColumnIndex(ContactsContract.Data.RAW_CONTACT_ID);
                    while (gc2.moveToNext()) inGroupRawIds.add(gc2.getLong(gRawIdx));
                }
            } catch (Throwable ignored) {
            } finally {
                if (gc2 != null) try { gc2.close(); } catch (Throwable ignored) {}
            }
            boolean backfillOk = true;
            ArrayList<ContentProviderOperation> grpOps = new ArrayList<>();
            for (Long rid : erpRawIds) {
                if (!duplicateRawIds.contains(rid) && !inGroupRawIds.contains(rid)) {
                    grpOps.add(ContentProviderOperation.newInsert(dataUriWithSync)
                        .withValue(ContactsContract.Data.RAW_CONTACT_ID, rid)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, groupId)
                        .build());
                    if (grpOps.size() >= 100) {
                        if (!applyNonBackrefOpsSafely(ctx, grpOps)) backfillOk = false;
                        grpOps.clear();
                    }
                }
            }
            if (!grpOps.isEmpty()) {
                if (!applyNonBackrefOpsSafely(ctx, grpOps)) backfillOk = false;
            }
            if (backfillOk) sErpBackfilled = true;
        }

        ArrayList<ContentProviderOperation> ops = new ArrayList<>();
        Set<String> seenInThisBatch = new HashSet<>();
        int addedCount = 0;
        int updatedCount = 0;
        int skippedPersonalCount = 0;
        int pendingNewInBatch = 0;

        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;

            String name = item.optString("name", "");
            String org = item.optString("org", "");
            JSONArray phones = item.optJSONArray("phones");

            List<String> cleanPhones = new ArrayList<>();
            boolean hadInputPhones = false;
            if (phones != null) {
                for (int pi = 0; pi < phones.length(); pi++) {
                    String p = phones.optString(pi, "");
                    String p10 = p.replaceAll("\\D", "");
                    if (p10.length() >= 10) {
                        p10 = p10.substring(p10.length() - 10);
                        hadInputPhones = true;
                        if (!personalSavedPhones.contains(p10) && !userDeletedPhones.contains(p10) && !cleanPhones.contains(p10)) {
                            cleanPhones.add(p10);
                        }
                    }
                }
            }
            if (cleanPhones.isEmpty()) {
                if (hadInputPhones) skippedPersonalCount++;
                continue;
            }

            boolean alreadySeen = false;
            for (String p10 : cleanPhones) {
                if (seenInThisBatch.contains(p10)) {
                    alreadySeen = true;
                    break;
                }
            }
            if (alreadySeen) continue;
            seenInThisBatch.addAll(cleanPhones);

            Long matchedRawId = null;
            for (String p10 : cleanPhones) {
                if (existingPhoneToRawId.containsKey(p10)) {
                    matchedRawId = existingPhoneToRawId.get(p10);
                    break;
                }
            }

            if (matchedRawId != null) {
                Set<String> existingNumbers = rawIdToExistingNumbers.get(matchedRawId);
                if (existingNumbers == null) {
                    existingNumbers = new HashSet<>();
                    rawIdToExistingNumbers.put(matchedRawId, existingNumbers);
                }
                boolean updatedAny = false;

                String curDispName = rawIdToDisplayName.get(matchedRawId);
                String newDispName = name != null ? name.trim() : "";
                if (!newDispName.isEmpty() && !newDispName.equals(curDispName)) {
                    ops.add(ContentProviderOperation.newUpdate(dataUriWithSync)
                        .withSelection(ContactsContract.Data.RAW_CONTACT_ID + " = ? AND " + ContactsContract.Data.MIMETYPE + " = ?",
                            new String[]{ String.valueOf(matchedRawId), ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE })
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, newDispName)
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.GIVEN_NAME, newDispName)
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.FAMILY_NAME, "")
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.MIDDLE_NAME, "")
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.PREFIX, "")
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.SUFFIX, "")
                        .build());
                    rawIdToDisplayName.put(matchedRawId, newDispName);
                    updatedAny = true;
                }

                String newOrg = org != null ? org.trim() : "";
                if (!newOrg.isEmpty()) {
                    String curOrg = rawIdToOrg.get(matchedRawId);
                    if (curOrg == null) {
                        ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                            .withValue(ContactsContract.Data.RAW_CONTACT_ID, matchedRawId)
                            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE)
                            .withValue(ContactsContract.CommonDataKinds.Organization.COMPANY, newOrg)
                            .build());
                        rawIdToOrg.put(matchedRawId, newOrg);
                        updatedAny = true;
                    } else if (!newOrg.equals(curOrg)) {
                        ops.add(ContentProviderOperation.newUpdate(dataUriWithSync)
                            .withSelection(ContactsContract.Data.RAW_CONTACT_ID + " = ? AND " + ContactsContract.Data.MIMETYPE + " = ?",
                                new String[]{ String.valueOf(matchedRawId), ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE })
                            .withValue(ContactsContract.CommonDataKinds.Organization.COMPANY, newOrg)
                            .build());
                        rawIdToOrg.put(matchedRawId, newOrg);
                        updatedAny = true;
                    }
                }

                for (String p10 : cleanPhones) {
                    if (!existingNumbers.contains(p10)) {
                        ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                            .withValue(ContactsContract.Data.RAW_CONTACT_ID, matchedRawId)
                            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                            .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, "+91" + p10)
                            .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_WORK)
                            .build());
                        existingNumbers.add(p10);
                        existingPhoneToRawId.put(p10, matchedRawId);
                        updatedAny = true;
                    }
                }
                if (updatedAny) updatedCount++;
            } else {
                int backRef = ops.size();
                ops.add(ContentProviderOperation.newInsert(rawUriWithSync)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, targetAccountType)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, targetAccountName)
                    .withValue(ContactsContract.RawContacts.SOURCE_ID, "ds_" + cleanPhones.get(0))
                    .withValue(ContactsContract.RawContacts.DIRTY, 0)
                    .build());

                ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                    .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, backRef)
                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                    .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                    .build());

                if (org != null && !org.trim().isEmpty()) {
                    ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, backRef)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Organization.COMPANY, org.trim())
                        .build());
                }

                for (int pi = 0; pi < cleanPhones.size(); pi++) {
                    String p10 = cleanPhones.get(pi);
                    ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, backRef)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, "+91" + p10)
                        .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, pi == 0 ? ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE : ContactsContract.CommonDataKinds.Phone.TYPE_WORK)
                        .build());
                }

                if (groupId > 0) {
                    ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, backRef)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, groupId)
                        .build());
                }

                pendingNewInBatch++;
            }

            if (ops.size() >= 120) {
                int batchRes = applyContactOpsSafely(ctx, ops, pendingNewInBatch);
                if (batchRes > 0) addedCount += batchRes;
                ops.clear();
                pendingNewInBatch = 0;
            }
        }

        if (!ops.isEmpty()) {
            int batchRes = applyContactOpsSafely(ctx, ops, pendingNewInBatch);
            if (batchRes > 0) addedCount += batchRes;
            ops.clear();
        }

        out.added = addedCount;
        out.updated = updatedCount;
        out.skippedPersonal = skippedPersonalCount;
        out.existingCount = existingPhoneToRawId.size();
        out.groupId = groupId;
        out.ungroupedVisible = sUngroupedVisible;
        out.accountUsed = targetAccountName + " (" + targetAccountType + ")";
        if (sLastBatchError != null || sLastSetupError != null) {
            out.lastError = (sLastBatchError != null ? sLastBatchError : "") + (sLastSetupError != null ? " | " + sLastSetupError : "");
        }
        return out;
    }

    private boolean isSuperAdminAuthorized() {
        try {
            Context ctx = getContext();
            if (ctx == null) return false;
            android.content.SharedPreferences sp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            return sp.getBoolean("is_super_admin", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean isTeamAuthorized() {
        try {
            Context ctx = getContext();
            if (ctx == null) return false;
            android.content.SharedPreferences sp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            return sp.getBoolean("is_super_admin", false) || sp.getBoolean("has_crm_access", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @PluginMethod
    public void getAccountContactCount(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            if (!isTeamAuthorized()) {
                ret.put("count", 0);
                ret.put("visibleCount", 0);
                call.resolve(ret);
                return;
            }
            ret.put("count", countErpRawContacts(getContext()));
            ret.put("visibleCount", countVisibleErpContacts(getContext()));
            ret.put("ungroupedVisible", sUngroupedVisible);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("count", 0);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void ensureAccount(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            AccountInfo info = ensureDurgaAccount(getContext());
            JSObject ret = new JSObject();
            ret.put("name", info.accountName);
            ret.put("type", info.accountType);
            ret.put("existingCount", countErpRawContacts(getContext()));
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("ensureAccount error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void requestCloudSync(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            Context ctx = getContext();
            ensureDurgaAccount(ctx);
            Account account = new Account(ACCOUNT_NAME, ACCOUNT_TYPE);
            Bundle extras = new Bundle();
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_MANUAL, true);
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_EXPEDITED, true);
            ContentResolver.requestSync(account, ContactsContract.AUTHORITY, extras);
            JSObject ret = new JSObject();
            ret.put("requested", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("requestCloudSync error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void cleanGmailContacts(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("deleted", 0);
        ret.put("disabled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncBatch(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsPermsCallback");
                return;
            }

            boolean resetDeleted = call.getBoolean("resetDeletedBlocklist", false);
            if (resetDeleted) {
                try {
                    getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE)
                        .edit().remove("erp_user_deleted_phones").apply();
                } catch (Throwable ignored) {}
            }

            JSArray items = call.getArray("contacts");
            if (items == null || items.length() == 0) {
                JSObject ret = new JSObject();
                ret.put("added", 0);
                ret.put("updated", 0);
                call.resolve(ret);
                return;
            }

            new Thread(() -> {
                try {
                    SyncOutcome out = syncContactsList(getContext(), items);
                    JSObject ret = new JSObject();
                    ret.put("totalReceived", out.totalReceived);
                    ret.put("added", out.added);
                    ret.put("updated", out.updated);
                    ret.put("skippedPersonal", out.skippedPersonal);
                    ret.put("existingCount", out.existingCount);
                    ret.put("gmailCleaned", out.cleanedLegacy);
                    ret.put("groupId", out.groupId);
                    ret.put("ungroupedVisible", out.ungroupedVisible);
                    ret.put("accountUsed", out.accountUsed);
                    if (out.lastError != null) {
                        ret.put("lastError", out.lastError);
                    }
                    call.resolve(ret);
                } catch (Throwable t) {
                    call.reject("Native contact sync failed: " + t.getMessage());
                }
            }).start();

        } catch (Throwable t) {
            call.reject("syncBatch error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void clearErpAccountContacts(PluginCall call) {
        try {
            if (!isSuperAdminAuthorized()) { call.reject("Super Admin access required"); return; }
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsPermsCallback");
                return;
            }
            new Thread(() -> {
                Context ctx = getContext();
                int deleted = 0;
                try {
                    Uri rawSyncUri = ContactsContract.RawContacts.CONTENT_URI.buildUpon()
                        .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                        .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_NAME, ACCOUNT_NAME)
                        .appendQueryParameter(ContactsContract.RawContacts.ACCOUNT_TYPE, ACCOUNT_TYPE)
                        .build();
                    deleted = ctx.getContentResolver().delete(
                        rawSyncUri,
                        ContactsContract.RawContacts.ACCOUNT_TYPE + " = ?",
                        new String[]{ ACCOUNT_TYPE }
                    );
                    ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE)
                        .edit().remove("erp_user_deleted_phones").apply();
                } catch (Throwable ignored) {}
                JSObject ret = new JSObject();
                ret.put("deleted", deleted);
                call.resolve(ret);
            }).start();
        } catch (Throwable t) {
            call.reject("clearErpAccountContacts error: " + t.getMessage());
        }
    }

    @PermissionCallback
    private void contactsPermsCallback(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("Permission denied: READ_CONTACTS / WRITE_CONTACTS");
            return;
        }
        String method = call != null ? call.getMethodName() : "";
        if ("clearErpAccountContacts".equals(method)) {
            clearErpAccountContacts(call);
        } else if ("cleanGmailContacts".equals(method)) {
            cleanGmailContacts(call);
        } else {
            syncBatch(call);
        }
    }
}
