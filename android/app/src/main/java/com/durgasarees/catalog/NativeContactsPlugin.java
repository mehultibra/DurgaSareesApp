package com.durgasarees.catalog;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.content.ContentProviderOperation;
import android.content.ContentUris;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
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
    private static volatile boolean sGmailCleaned = false;
    private static volatile boolean sErpDeduped = false;
    private String mLastBatchError = null;
    private String mLastSetupError = null;
    private int mUngroupedVisible = -1;

    @Override
    public void load() {
        super.load();
        try {
            android.content.SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", android.content.Context.MODE_PRIVATE);
            if (sp.getBoolean("is_super_admin", false) && getPermissionState("contacts") == PermissionState.GRANTED) {
                ensureDurgaAccount();
            }
        } catch (Throwable ignored) {}
    }

    private int applyContactOpsSafely(ArrayList<ContentProviderOperation> ops, int newContactsInBatch) {
        if (ops == null || ops.isEmpty()) return 0;
        try {
            getContext().getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
            return newContactsInBatch;
        } catch (Throwable t1) {
            mLastBatchError = t1.getMessage();
            android.util.Log.e("NativeContacts", "applyBatch failed on Phone/ERP group: " + t1.getMessage(), t1);
            return 0;
        }
    }

    private static class AccountInfo {
        final String accountName;
        final String accountType;
        final long groupId;

        AccountInfo(String accountName, String accountType, long groupId) {
            this.accountName = accountName;
            this.accountType = accountType;
            this.groupId = groupId;
        }
    }

    private AccountInfo ensureDurgaAccount() {
        String targetName = null;
        String targetType = null;
        mLastSetupError = null;
        mUngroupedVisible = 1;
        try {
            // Detect native local Phone account (Samsung: vnd.sec.contact.phone; stock Android: null/null)
            Cursor ac = null;
            try {
                ac = getContext().getContentResolver().query(
                    ContactsContract.RawContacts.CONTENT_URI,
                    new String[]{ ContactsContract.RawContacts.ACCOUNT_NAME, ContactsContract.RawContacts.ACCOUNT_TYPE },
                    ContactsContract.RawContacts.ACCOUNT_TYPE + " = ?",
                    new String[]{ "vnd.sec.contact.phone" },
                    ContactsContract.RawContacts._ID + " ASC"
                );
                if (ac != null && ac.moveToFirst()) {
                    targetName = ac.getString(0);
                    targetType = ac.getString(1);
                }
            } catch (Throwable ignored) {
            } finally {
                if (ac != null) try { ac.close(); } catch (Throwable ignored) {}
            }

            if (targetType == null && "samsung".equalsIgnoreCase(android.os.Build.MANUFACTURER)) {
                targetName = "vnd.sec.contact.phone";
                targetType = "vnd.sec.contact.phone";
            }

            // Ensure a visible "Durga Sarees ERP" Group exists inside local Phone storage
            long groupId = -1;
            Cursor gc = null;
            try {
                String gSel = (targetType != null && targetName != null)
                    ? (ContactsContract.Groups.TITLE + " = ? AND " + ContactsContract.Groups.ACCOUNT_NAME + " = ? AND " + ContactsContract.Groups.ACCOUNT_TYPE + " = ? AND " + ContactsContract.Groups.DELETED + " = 0")
                    : (ContactsContract.Groups.TITLE + " = ? AND " + ContactsContract.Groups.ACCOUNT_TYPE + " IS NULL AND " + ContactsContract.Groups.DELETED + " = 0");
                String[] gArgs = (targetType != null && targetName != null)
                    ? new String[]{ ACCOUNT_NAME, targetName, targetType }
                    : new String[]{ ACCOUNT_NAME };
                gc = getContext().getContentResolver().query(
                    ContactsContract.Groups.CONTENT_URI,
                    new String[]{ ContactsContract.Groups._ID, ContactsContract.Groups.GROUP_VISIBLE },
                    gSel,
                    gArgs,
                    ContactsContract.Groups._ID + " ASC"
                );
                if (gc != null && gc.moveToFirst()) {
                    groupId = gc.getLong(0);
                    int vis = gc.getInt(1);
                    if (groupId > 0 && vis != 1) {
                        Uri gUpdUri = ContentUris.withAppendedId(ContactsContract.Groups.CONTENT_URI, groupId);
                        ContentValues gUpd = new ContentValues();
                        gUpd.put(ContactsContract.Groups.GROUP_VISIBLE, 1);
                        getContext().getContentResolver().update(gUpdUri, gUpd, null, null);
                    }
                }
            } catch (Throwable gt) {
                mLastSetupError = "GroupQ: " + gt.getMessage();
            } finally {
                if (gc != null) try { gc.close(); } catch (Throwable ignored) {}
            }

            if (groupId <= 0) {
                try {
                    ContentValues gv = new ContentValues();
                    if (targetName != null && targetType != null) {
                        gv.put(ContactsContract.Groups.ACCOUNT_NAME, targetName);
                        gv.put(ContactsContract.Groups.ACCOUNT_TYPE, targetType);
                    } else {
                        gv.putNull(ContactsContract.Groups.ACCOUNT_TYPE);
                    }
                    gv.put(ContactsContract.Groups.TITLE, ACCOUNT_NAME);
                    gv.put(ContactsContract.Groups.GROUP_VISIBLE, 1);
                    Uri insUri = getContext().getContentResolver().insert(ContactsContract.Groups.CONTENT_URI, gv);
                    if (insUri != null) {
                        groupId = ContentUris.parseId(insUri);
                    }
                } catch (Throwable gi) {
                    mLastSetupError = (mLastSetupError != null ? mLastSetupError + "; " : "") + "GroupI: " + gi.getMessage();
                }
            }

            return new AccountInfo(targetName, targetType, groupId);
        } catch (Throwable ignored) {
            return new AccountInfo(targetName, targetType, -1);
        }
    }

    private int cleanGmailErpContacts() {
        int deleted = 0;
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID },
                "((" + ContactsContract.RawContacts.ACCOUNT_TYPE + " = 'com.google' AND (" +
                ContactsContract.RawContacts.DISPLAY_NAME_PRIMARY + " LIKE '%[%]%' OR " +
                ContactsContract.RawContacts.DISPLAY_NAME_PRIMARY + " LIKE '%(Ag:%' OR " +
                ContactsContract.RawContacts.DISPLAY_NAME_PRIMARY + " LIKE '\u2605 Agent:%')) OR " +
                ContactsContract.RawContacts.ACCOUNT_TYPE + " = '" + ACCOUNT_TYPE + "')" +
                " AND " + ContactsContract.RawContacts.DELETED + " = 0",
                null,
                null
            );
            if (c != null) {
                int idIdx = c.getColumnIndex(ContactsContract.RawContacts._ID);
                ArrayList<ContentProviderOperation> deleteOps = new ArrayList<>();
                Uri uriWithSync = ContactsContract.RawContacts.CONTENT_URI.buildUpon()
                    .appendQueryParameter(ContactsContract.CALLER_IS_SYNCADAPTER, "true")
                    .build();

                while (c.moveToNext()) {
                    long rawId = c.getLong(idIdx);
                    deleteOps.add(ContentProviderOperation.newDelete(uriWithSync)
                        .withSelection(ContactsContract.RawContacts._ID + " = ?", new String[]{ String.valueOf(rawId) })
                        .build());
                    deleted++;

                    if (deleteOps.size() >= 100) {
                        try {
                            getContext().getContentResolver().applyBatch(ContactsContract.AUTHORITY, deleteOps);
                        } catch (Throwable ignored) {}
                        deleteOps.clear();
                    }
                }
                if (!deleteOps.isEmpty()) {
                    try {
                        getContext().getContentResolver().applyBatch(ContactsContract.AUTHORITY, deleteOps);
                    } catch (Throwable ignored) {}
                    deleteOps.clear();
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) {
                try { c.close(); } catch (Throwable ignored) {}
            }
        }
        try {
            AccountManager am = AccountManager.get(getContext());
            for (Account acc : am.getAccountsByType(ACCOUNT_TYPE)) {
                am.removeAccountExplicitly(acc);
            }
        } catch (Throwable ignored) {}
        return deleted;
    }

    private Set<Long> getErpGroupRawIds() {
        Set<Long> groupRawIds = new HashSet<>();
        AccountInfo acct = ensureDurgaAccount();
        if (acct.groupId <= 0) return groupRawIds;

        Set<Long> inGroup = new HashSet<>();
        Cursor gc = null;
        try {
            gc = getContext().getContentResolver().query(
                ContactsContract.Data.CONTENT_URI,
                new String[]{ ContactsContract.Data.RAW_CONTACT_ID },
                ContactsContract.Data.MIMETYPE + " = ? AND " + ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID + " = ?",
                new String[]{ ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE, String.valueOf(acct.groupId) },
                null
            );
            if (gc != null) {
                int rIdx = gc.getColumnIndex(ContactsContract.Data.RAW_CONTACT_ID);
                while (gc.moveToNext()) inGroup.add(gc.getLong(rIdx));
            }
        } catch (Throwable ignored) {
        } finally {
            if (gc != null) try { gc.close(); } catch (Throwable ignored) {}
        }
        if (inGroup.isEmpty()) return groupRawIds;

        Cursor rc = null;
        try {
            String rawSel = (acct.accountType != null)
                ? (ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 0")
                : (ContactsContract.RawContacts.ACCOUNT_TYPE + " IS NULL AND " + ContactsContract.RawContacts.DELETED + " = 0");
            String[] rawArgs = (acct.accountType != null) ? new String[]{ acct.accountType } : null;
            rc = getContext().getContentResolver().query(
                ContactsContract.RawContacts.CONTENT_URI,
                new String[]{ ContactsContract.RawContacts._ID },
                rawSel,
                rawArgs,
                null
            );
            if (rc != null) {
                int idIdx = rc.getColumnIndex(ContactsContract.RawContacts._ID);
                while (rc.moveToNext()) {
                    long rid = rc.getLong(idIdx);
                    if (inGroup.contains(rid)) groupRawIds.add(rid);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (rc != null) try { rc.close(); } catch (Throwable ignored) {}
        }
        return groupRawIds;
    }

    private int countErpRawContacts() {
        return getErpGroupRawIds().size();
    }

    private int countVisibleErpContacts() {
        int visible = 0;
        Set<Long> rawIds = getErpGroupRawIds();
        if (rawIds.isEmpty()) return 0;

        Cursor dc = null;
        try {
            dc = getContext().getContentResolver().query(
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

    @PluginMethod
    public void getAccountContactCount(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("count", countErpRawContacts());
            ret.put("visibleCount", countVisibleErpContacts());
            ret.put("ungroupedVisible", mUngroupedVisible);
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
            AccountInfo info = ensureDurgaAccount();
            JSObject ret = new JSObject();
            ret.put("name", info.accountName);
            ret.put("type", info.accountType);
            ret.put("existingCount", countErpRawContacts());
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("ensureAccount error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void cleanGmailContacts(PluginCall call) {
        try {
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsPermsCallback");
                return;
            }
            new Thread(() -> {
                int count = cleanGmailErpContacts();
                JSObject ret = new JSObject();
                ret.put("deleted", count);
                call.resolve(ret);
            }).start();
        } catch (Throwable t) {
            call.reject("cleanGmailContacts error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void syncBatch(PluginCall call) {
        try {
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsPermsCallback");
                return;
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
                    mLastBatchError = null;
                    // 1. Ensure dedicated "Durga Sarees ERP" account exists and get group
                    AccountInfo acctInfo = ensureDurgaAccount();
                    String targetAccountName = acctInfo.accountName;
                    String targetAccountType = acctInfo.accountType;
                    long groupId = acctInfo.groupId;

                    // 2. Perform one-time cleanup of legacy ERP contacts from com.google
                    int cleanedCount = 0;
                    if (!sGmailCleaned) {
                        cleanedCount = cleanGmailErpContacts();
                        sGmailCleaned = true;
                    }

                    // 3. Map existing contacts inside local Phone storage (never create duplicates; track ERP-owned entries)
                    Map<String, Long> existingPhoneToRawId = new HashMap<>();
                    Map<Long, Set<String>> rawIdToExistingNumbers = new HashMap<>();
                    Set<Long> erpRawIds = new java.util.LinkedHashSet<>();
                    Set<Long> inGroupRawIds = new HashSet<>();
                    Set<Long> erpOwnedRawIds = new HashSet<>();

                    if (groupId > 0) {
                        Cursor gc2 = null;
                        try {
                            gc2 = getContext().getContentResolver().query(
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
                    }

                    String rawSel = (targetAccountType != null)
                        ? (ContactsContract.RawContacts.ACCOUNT_TYPE + " = ? AND " + ContactsContract.RawContacts.DELETED + " = 0")
                        : (ContactsContract.RawContacts.ACCOUNT_TYPE + " IS NULL AND " + ContactsContract.RawContacts.DELETED + " = 0");
                    String[] rawArgs = (targetAccountType != null) ? new String[]{ targetAccountType } : null;

                    Cursor rc = null;
                    try {
                        rc = getContext().getContentResolver().query(
                            ContactsContract.RawContacts.CONTENT_URI,
                            new String[]{ ContactsContract.RawContacts._ID, ContactsContract.RawContacts.DISPLAY_NAME_PRIMARY },
                            rawSel,
                            rawArgs,
                            ContactsContract.RawContacts._ID + " ASC"
                        );
                        if (rc != null) {
                            int rIdIdx = rc.getColumnIndex(ContactsContract.RawContacts._ID);
                            int rNameIdx = rc.getColumnIndex(ContactsContract.RawContacts.DISPLAY_NAME_PRIMARY);
                            while (rc.moveToNext()) {
                                long rid = rc.getLong(rIdIdx);
                                erpRawIds.add(rid);
                                String disp = (rNameIdx >= 0) ? rc.getString(rNameIdx) : null;
                                if (inGroupRawIds.contains(rid) || (disp != null && (disp.contains("[") || disp.contains("(Ag:") || disp.startsWith("\u2605 Agent:")))) {
                                    erpOwnedRawIds.add(rid);
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                    } finally {
                        if (rc != null) try { rc.close(); } catch (Throwable ignored) {}
                    }

                    java.util.LinkedHashMap<Long, Set<String>> rawPhonesMap = new java.util.LinkedHashMap<>();
                    for (Long rid : erpRawIds) {
                        rawPhonesMap.put(rid, new HashSet<>());
                    }

                    Cursor cursor = null;
                    try {
                        cursor = getContext().getContentResolver().query(
                            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                            new String[]{ ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID },
                            null,
                            null,
                            ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID + " ASC"
                        );
                        if (cursor != null) {
                            int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                            int rawIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.RAW_CONTACT_ID);
                            while (cursor.moveToNext()) {
                                long rawId = cursor.getLong(rawIdx);
                                if (!erpRawIds.contains(rawId)) continue;
                                String num = cursor.getString(numIdx);
                                if (num != null) {
                                    String clean10 = num.replaceAll("\\D", "");
                                    if (clean10.length() >= 10) {
                                        clean10 = clean10.substring(clean10.length() - 10);
                                        Set<String> set = rawPhonesMap.get(rawId);
                                        if (set != null) set.add(clean10);
                                    }
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                    } finally {
                        if (cursor != null) {
                            try { cursor.close(); } catch (Throwable ignored) {}
                        }
                    }

                    Set<Long> duplicateRawIds = new HashSet<>();
                    for (Map.Entry<Long, Set<String>> entry : rawPhonesMap.entrySet()) {
                        long rawId = entry.getKey();
                        Set<String> phonesSet = entry.getValue();
                        boolean isDup = false;
                        for (String p10 : phonesSet) {
                            if (existingPhoneToRawId.containsKey(p10)) {
                                isDup = true;
                                break;
                            }
                        }
                        if (isDup && erpOwnedRawIds.contains(rawId)) {
                            duplicateRawIds.add(rawId);
                        } else if (!phonesSet.isEmpty()) {
                            rawIdToExistingNumbers.put(rawId, new HashSet<>(phonesSet));
                            for (String p10 : phonesSet) {
                                if (!existingPhoneToRawId.containsKey(p10)) {
                                    existingPhoneToRawId.put(p10, rawId);
                                }
                            }
                        }
                    }

                    Uri rawUriWithSync = ContactsContract.RawContacts.CONTENT_URI;
                    Uri dataUriWithSync = ContactsContract.Data.CONTENT_URI;

                    // Remove pre-existing double ERP contacts inside local Phone storage (never touches personal contacts)
                    if (!duplicateRawIds.isEmpty()) {
                        ArrayList<ContentProviderOperation> dupOps = new ArrayList<>();
                        for (Long dupId : duplicateRawIds) {
                            dupOps.add(ContentProviderOperation.newDelete(ContactsContract.RawContacts.CONTENT_URI)
                                .withSelection(ContactsContract.RawContacts._ID + " = ?", new String[]{ String.valueOf(dupId) })
                                .build());
                            if (dupOps.size() >= 100) {
                                try { getContext().getContentResolver().applyBatch(ContactsContract.AUTHORITY, dupOps); } catch (Throwable ignored) {}
                                dupOps.clear();
                            }
                        }
                        if (!dupOps.isEmpty()) {
                            try { getContext().getContentResolver().applyBatch(ContactsContract.AUTHORITY, dupOps); } catch (Throwable ignored) {}
                        }
                    }

                    // One-time backfill: ensure any pre-existing ungrouped ERP-named Phone contacts belong to the ERP group
                    if (!sErpDeduped && groupId > 0 && !erpOwnedRawIds.isEmpty()) {
                        ArrayList<ContentProviderOperation> grpOps = new ArrayList<>();
                        for (Long rid : erpOwnedRawIds) {
                            if (!duplicateRawIds.contains(rid) && !inGroupRawIds.contains(rid)) {
                                grpOps.add(ContentProviderOperation.newInsert(dataUriWithSync)
                                    .withValue(ContactsContract.Data.RAW_CONTACT_ID, rid)
                                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE)
                                    .withValue(ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, groupId)
                                    .build());
                                inGroupRawIds.add(rid);
                                if (grpOps.size() >= 100) {
                                    applyContactOpsSafely(grpOps, 0);
                                    grpOps.clear();
                                }
                            }
                        }
                        if (!grpOps.isEmpty()) {
                            applyContactOpsSafely(grpOps, 0);
                        }
                        sErpDeduped = true;
                    }

                    ArrayList<ContentProviderOperation> ops = new ArrayList<>();
                    Set<String> seenInThisBatch = new HashSet<>();
                    int addedCount = 0;
                    int updatedCount = 0;
                    int pendingNewInBatch = 0;

                    for (int i = 0; i < items.length(); i++) {
                        JSONObject item = items.optJSONObject(i);
                        if (item == null) continue;

                        String name = item.optString("name", "");
                        String org = item.optString("org", "");
                        JSONArray phones = item.optJSONArray("phones");

                        List<String> cleanPhones = new ArrayList<>();
                        if (phones != null) {
                            for (int pi = 0; pi < phones.length(); pi++) {
                                String p = phones.optString(pi, "");
                                String p10 = p.replaceAll("\\D", "");
                                if (p10.length() >= 10) {
                                    p10 = p10.substring(p10.length() - 10);
                                    if (!cleanPhones.contains(p10)) {
                                        cleanPhones.add(p10);
                                    }
                                }
                            }
                        }
                        if (cleanPhones.isEmpty()) continue;

                        // Deduplicate duplicate party accounts sharing phone numbers in the same batch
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
                            // Existing Contact in account -> update phone numbers if missing
                            Set<String> existingNumbers = rawIdToExistingNumbers.get(matchedRawId);
                            if (existingNumbers == null) {
                                existingNumbers = new HashSet<>();
                                rawIdToExistingNumbers.put(matchedRawId, existingNumbers);
                            }
                            boolean updatedAny = false;

                            // If this is an ERP agent contact, ensure contact display name reflects the agent
                            if (erpOwnedRawIds.contains(matchedRawId) && item.optBoolean("isAgent", false) && name != null && !name.trim().isEmpty()) {
                                ops.add(ContentProviderOperation.newUpdate(dataUriWithSync)
                                    .withSelection(ContactsContract.Data.RAW_CONTACT_ID + " = ? AND " + ContactsContract.Data.MIMETYPE + " = ?",
                                        new String[]{ String.valueOf(matchedRawId), ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE })
                                    .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                                    .build());
                                updatedAny = true;
                            }

                            if (groupId > 0 && erpOwnedRawIds.contains(matchedRawId) && !inGroupRawIds.contains(matchedRawId)) {
                                ops.add(ContentProviderOperation.newInsert(dataUriWithSync)
                                    .withValue(ContactsContract.Data.RAW_CONTACT_ID, matchedRawId)
                                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE)
                                    .withValue(ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, groupId)
                                    .build());
                                inGroupRawIds.add(matchedRawId);
                                updatedAny = true;
                            }

                            if (erpOwnedRawIds.contains(matchedRawId)) {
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
                            }
                            if (updatedAny) updatedCount++;
                        } else {
                            // New Contact -> insert into local Phone storage
                            int backRef = ops.size();
                            ContentProviderOperation.Builder rawBuilder = ContentProviderOperation.newInsert(rawUriWithSync);
                            if (targetAccountType != null && targetAccountName != null) {
                                rawBuilder.withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, targetAccountType);
                                rawBuilder.withValue(ContactsContract.RawContacts.ACCOUNT_NAME, targetAccountName);
                            } else {
                                rawBuilder.withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, (String) null);
                            }
                            ops.add(rawBuilder.build());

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
                            addedCount += applyContactOpsSafely(ops, pendingNewInBatch);
                            ops.clear();
                            pendingNewInBatch = 0;
                        }
                    }

                    if (!ops.isEmpty()) {
                        addedCount += applyContactOpsSafely(ops, pendingNewInBatch);
                        ops.clear();
                        pendingNewInBatch = 0;
                    }

                    JSObject ret = new JSObject();
                    ret.put("totalReceived", items.length());
                    ret.put("added", addedCount);
                    ret.put("updated", updatedCount);
                    ret.put("existingCount", existingPhoneToRawId.size());
                    ret.put("gmailCleaned", cleanedCount);
                    ret.put("groupId", groupId);
                    ret.put("ungroupedVisible", mUngroupedVisible);
                    ret.put("accountUsed", (targetAccountType != null ? "Phone (" + targetAccountType + ")" : "Local Device") + " [Grp: " + ACCOUNT_NAME + "]");
                    if (mLastBatchError != null || mLastSetupError != null) {
                        ret.put("lastError", (mLastBatchError != null ? mLastBatchError : "") + (mLastSetupError != null ? " | " + mLastSetupError : ""));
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

    @PermissionCallback
    private void contactsPermsCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            syncBatch(call);
        } else {
            call.reject("Permission denied: READ_CONTACTS / WRITE_CONTACTS");
        }
    }
}
