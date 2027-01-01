package com.durgasarees.catalog;

import android.Manifest;
import android.appwidget.AppWidgetManager;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GetTokenResult;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.android.gms.tasks.Tasks;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(
    name = "CallMonitor",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class CallMonitorPlugin extends Plugin {
    private static volatile boolean isEnabled = false;
    private static CallMonitorPlugin instance;
    private static final ExecutorService sCloudPushPool = Executors.newSingleThreadExecutor();
    private static volatile java.util.Map<String, String> sErpCallerCache = null;
    private static volatile long sErpCacheLastModified = -1L;
    private static volatile java.util.Set<String> sNoNotifyCache = null;
    private static volatile java.util.Map<String, String> sSalesHintsCache = null;

    private static synchronized void invalidateErpCallerCache() {
        sErpCallerCache = null;
        sErpCacheLastModified = -1L;
        sNoNotifyCache = null;
        sSalesHintsCache = null;
    }

    private static synchronized void writeInternalJson(Context ctx, String fname, String jsonStr) {
        if (ctx == null || jsonStr == null) return;
        try (java.io.FileOutputStream fos = ctx.openFileOutput(fname, Context.MODE_PRIVATE)) {
            fos.write(jsonStr.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (Throwable ignored) {}
    }

    private static synchronized org.json.JSONObject readInternalJson(Context ctx, String fname) {
        if (ctx == null) return null;
        try {
            java.io.File f = new java.io.File(ctx.getFilesDir(), fname);
            if (!f.exists() || f.length() == 0) return null;
            byte[] bytes = new byte[(int) f.length()];
            try (java.io.DataInputStream dis = new java.io.DataInputStream(new java.io.FileInputStream(f))) {
                dis.readFully(bytes);
            }
            return new org.json.JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
        } catch (Throwable ignored) {
            return null;
        }
    }

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) {
            instance = null;
        }
    }

    private boolean isTeamAuthorized() {
        try {
            Context ctx = getContext();
            if (ctx == null) return false;
            SharedPreferences sp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            return sp.getBoolean("is_super_admin", false) || sp.getBoolean("has_crm_access", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @PluginMethod
    public void enable(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                call.reject("Team access required");
                return;
            }
            isEnabled = true;
            call.resolve();
        } catch (Throwable t) {
            call.reject("CallMonitor enable error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void disable(PluginCall call) {
        try {
            isEnabled = false;
            call.resolve();
        } catch (Throwable t) {
            call.reject("CallMonitor disable error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void setPopupEnabled(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            boolean enabled = call.getBoolean("enabled", true);
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            sp.edit().putBoolean("call_popup_enabled", enabled).apply();
            call.resolve();
        } catch (Throwable t) {
            call.reject("setPopupEnabled error: " + t.getMessage());
        }
    }

    private static void clearCallerDirectoryFiles(Context ctx) {
        invalidateErpCallerCache();
        DurgaCallScreeningService.clearCallerDatabase(ctx);
        if (ctx == null) return;
        try { ctx.deleteFile("erp_no_notify_phones.json"); } catch (Throwable ignored) {}
        try { ctx.deleteFile("erp_caller_sales_hints.json"); } catch (Throwable ignored) {}
        try { ctx.getSharedPreferences("ds_erp_directory", Context.MODE_PRIVATE).edit().clear().apply(); } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void setStaffPhone(PluginCall call) {
        try {
            String raw = call.getString("phone10", "");
            String p10 = raw != null ? raw.replaceAll("\\D", "") : "";
            if (p10.length() > 10) p10 = p10.substring(p10.length() - 10);
            boolean hasCrm = call.getBoolean("hasCrmAccess", false);
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            sp.edit()
                .putString("staff_phone10", p10.length() == 10 ? p10 : "")
                .putBoolean("has_crm_access", hasCrm)
                .commit();
            if (!hasCrm && !sp.getBoolean("is_super_admin", false)) {
                clearCallerDirectoryFiles(getContext());
            }
            call.resolve();
        } catch (Throwable t) {
            call.reject("setStaffPhone error: " + t.getMessage());
        }
    }

    private static void setWidgetComponentEnabled(Context ctx, boolean enabled) {
        if (ctx == null) return;
        try {
            PackageManager pm = ctx.getPackageManager();
            if (pm != null) {
                pm.setComponentEnabledSetting(
                    new ComponentName(ctx, CrmFollowUpWidgetProvider.class),
                    enabled ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                );
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void setSuperAdmin(PluginCall call) {
        try {
            boolean isSuper = call.getBoolean("isSuperAdmin", false);
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            sp.edit().putBoolean("is_super_admin", isSuper).commit();
            SharedPreferences widgetSp = getContext().getSharedPreferences(CrmFollowUpWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            if (!isSuper) {
                if (!sp.getBoolean("has_crm_access", false)) {
                    clearCallerDirectoryFiles(getContext());
                }
                try { FirebaseMessaging.getInstance().unsubscribeFromTopic(DurgaMessagingService.TOPIC_SUPER_ADMIN); } catch (Throwable ignored) {}
                widgetSp.edit()
                    .putBoolean(CrmFollowUpWidgetProvider.KEY_IS_SUPER_ADMIN, false)
                    .remove(CrmFollowUpWidgetProvider.KEY_ITEMS_JSON)
                    .remove(CrmFollowUpWidgetProvider.KEY_DUE_COUNT)
                    .remove(CrmFollowUpWidgetProvider.KEY_DUE_DATE)
                    .remove(CrmFollowUpWidgetProvider.KEY_LAST_CLICKED_CODE)
                    .remove("pending_crm_open_target")
                    .remove("pending_crm_party_code")
                    .apply();
                CrmFollowUpWidgetProvider.refreshAllWidgets(getContext());
                setWidgetComponentEnabled(getContext(), false);
            } else {
                try { FirebaseMessaging.getInstance().subscribeToTopic(DurgaMessagingService.TOPIC_SUPER_ADMIN); } catch (Throwable ignored) {}
                widgetSp.edit().putBoolean(CrmFollowUpWidgetProvider.KEY_IS_SUPER_ADMIN, true).apply();
                setWidgetComponentEnabled(getContext(), true);
                CrmFollowUpWidgetProvider.refreshAllWidgets(getContext());
            }
            call.resolve();
        } catch (Throwable t) {
            call.reject("setSuperAdmin error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void updateCrmFollowUpWidget(PluginCall call) {
        try {
            Context ctx = getContext();
            SharedPreferences callSp = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            SharedPreferences widgetSp = ctx.getSharedPreferences(CrmFollowUpWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            boolean isSuper = callSp.getBoolean("is_super_admin", false);
            if (!isSuper) {
                widgetSp.edit()
                    .putBoolean(CrmFollowUpWidgetProvider.KEY_IS_SUPER_ADMIN, false)
                    .remove(CrmFollowUpWidgetProvider.KEY_ITEMS_JSON)
                    .remove(CrmFollowUpWidgetProvider.KEY_DUE_COUNT)
                    .remove(CrmFollowUpWidgetProvider.KEY_DUE_DATE)
                    .apply();
                CrmFollowUpWidgetProvider.refreshAllWidgets(ctx);
                setWidgetComponentEnabled(ctx, false);
                JSObject ret = new JSObject();
                ret.put("updated", false);
                call.resolve(ret);
                return;
            }

            JSArray rawItems = call.getArray("items");
            org.json.JSONArray compact = new org.json.JSONArray();
            if (rawItems != null) {
                int max = Math.min(100, rawItems.length());
                for (int i = 0; i < max; i++) {
                    org.json.JSONObject src = rawItems.optJSONObject(i);
                    if (src == null) continue;
                    String noteTxt = src.optString("note", "");
                    if (noteTxt.length() > 280) noteTxt = noteTxt.substring(0, 280) + "\u2026";
                    org.json.JSONObject row = new org.json.JSONObject();
                    row.put("docId", src.optString("docId", ""));
                    row.put("partyCode", src.optString("partyCode", ""));
                    row.put("partyName", src.optString("partyName", ""));
                    row.put("station", src.optString("station", ""));
                    row.put("followUpDate", src.optString("followUpDate", ""));
                    row.put("promisedAmount", src.optDouble("promisedAmount", 0));
                    row.put("note", noteTxt);
                    row.put("isOverdue", src.optBoolean("isOverdue", false));
                    row.put("isToday", src.optBoolean("isToday", false));
                    compact.put(row);
                }
            }
            Integer dueCount = call.getInt("dueCount");
            SharedPreferences.Editor ed = widgetSp.edit()
                .putBoolean(CrmFollowUpWidgetProvider.KEY_IS_SUPER_ADMIN, true)
                .putString(CrmFollowUpWidgetProvider.KEY_ITEMS_JSON, compact.toString());
            if (dueCount != null && dueCount >= 0) {
                String todayStr = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(new java.util.Date());
                ed.putInt(CrmFollowUpWidgetProvider.KEY_DUE_COUNT, dueCount);
                ed.putString(CrmFollowUpWidgetProvider.KEY_DUE_DATE, todayStr);
            } else {
                ed.remove(CrmFollowUpWidgetProvider.KEY_DUE_COUNT);
                ed.remove(CrmFollowUpWidgetProvider.KEY_DUE_DATE);
            }
            ed.apply();

            setWidgetComponentEnabled(ctx, true);
            CrmFollowUpWidgetProvider.refreshAllWidgets(ctx);

            JSObject ret = new JSObject();
            ret.put("updated", true);
            ret.put("count", compact.length());
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("updateCrmFollowUpWidget error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void pinCrmFollowUpWidget(PluginCall call) {
        try {
            Context ctx = getContext();
            boolean isSuper = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE).getBoolean("is_super_admin", false);
            if (!isSuper) {
                call.reject("Super Admin access required");
                return;
            }
            setWidgetComponentEnabled(ctx, true);
            boolean supported = false;
            boolean requested = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AppWidgetManager awm = AppWidgetManager.getInstance(ctx);
                if (awm != null && awm.isRequestPinAppWidgetSupported()) {
                    supported = true;
                    requested = awm.requestPinAppWidget(new ComponentName(ctx, CrmFollowUpWidgetProvider.class), null, null);
                }
            }
            JSObject ret = new JSObject();
            ret.put("supported", supported);
            ret.put("requested", requested);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("pinCrmFollowUpWidget error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void consumePendingCrmTarget(PluginCall call) {
        try {
            Context ctx = getContext();
            boolean isSuper = ctx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE).getBoolean("is_super_admin", false);
            SharedPreferences widgetSp = ctx.getSharedPreferences(CrmFollowUpWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            String openTarget = widgetSp.getString("pending_crm_open_target", "");
            String partyCode = widgetSp.getString("pending_crm_party_code", "");
            if (!openTarget.isEmpty() || !partyCode.isEmpty()) {
                widgetSp.edit().remove("pending_crm_open_target").remove("pending_crm_party_code").apply();
            }
            JSObject ret = new JSObject();
            if (!isSuper) {
                ret.put("openTarget", "");
                ret.put("partyCode", "");
            } else {
                ret.put("openTarget", openTarget);
                ret.put("partyCode", partyCode);
            }
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("openTarget", "");
            ret.put("partyCode", "");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                call.reject("Team access required");
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "adminNotifPermsCallback");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("requestNotificationPermission error: " + t.getMessage());
        }
    }

    @PermissionCallback
    private void adminNotifPermsCallback(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void showNewUserNotification(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                call.reject("Team access required");
                return;
            }
            String title = call.getString("title", "🆕 New User Logged In");
            String body = call.getString("body", "Tap to link party and assign B2B pricing");
            String phone = call.getString("phone", "");
            DurgaMessagingService.showNewUserNotification(getContext(), title, body, phone);
            call.resolve();
        } catch (Throwable t) {
            call.reject("showNewUserNotification error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void consumePendingAdminRoute(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                JSObject ret = new JSObject();
                ret.put("openLiveAdmin", false);
                call.resolve(ret);
                return;
            }
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            boolean openLive = sp.getBoolean("pending_open_live_admin", false);
            String phone = sp.getString("pending_open_live_admin_phone", "");
            if (openLive) {
                sp.edit().remove("pending_open_live_admin").remove("pending_open_live_admin_phone").apply();
            }
            JSObject ret = new JSObject();
            ret.put("openLiveAdmin", openLive);
            ret.put("phone", phone);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("openLiveAdmin", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void syncCallerDirectory(PluginCall call) {
        try {
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            boolean isSuperAdmin = sp.getBoolean("is_super_admin", false);
            boolean hasCrm = sp.getBoolean("has_crm_access", false);

            if (!isSuperAdmin && !hasCrm) {
                invalidateErpCallerCache();
                DurgaCallScreeningService.clearCallerDatabase(getContext());
                try { getContext().deleteFile("erp_no_notify_phones.json"); } catch (Throwable ignored) {}
                try { getContext().deleteFile("erp_caller_sales_hints.json"); } catch (Throwable ignored) {}
                try { getContext().getSharedPreferences("ds_erp_directory", Context.MODE_PRIVATE).edit().clear().apply(); } catch (Throwable ignored) {}
                try { FirebaseMessaging.getInstance().unsubscribeFromTopic(DurgaMessagingService.TOPIC_SUPER_ADMIN); } catch (Throwable ignored) {}
                call.resolve();
                return;
            }
            if (isSuperAdmin) {
                try { FirebaseMessaging.getInstance().subscribeToTopic(DurgaMessagingService.TOPIC_SUPER_ADMIN); } catch (Throwable ignored) {}
            } else {
                try { FirebaseMessaging.getInstance().unsubscribeFromTopic(DurgaMessagingService.TOPIC_SUPER_ADMIN); } catch (Throwable ignored) {}
            }

            JSObject callers = call.getObject("callers");
            if (callers != null) {
                DurgaCallScreeningService.saveCallerDatabase(getContext(), callers.toString());
            }
            JSObject noNotify = call.getObject("noNotify");
            if (noNotify != null) {
                writeInternalJson(getContext(), "erp_no_notify_phones.json", noNotify.toString());
            }
            JSObject salesHints = call.getObject("salesHints");
            if (salesHints != null) {
                writeInternalJson(getContext(), "erp_caller_sales_hints.json", salesHints.toString());
            }
            if (callers != null || noNotify != null || salesHints != null) {
                invalidateErpCallerCache();
                getOrLoadErpCache(getContext());
            }
            call.resolve();
        } catch (Throwable t) {
            call.reject("syncCallerDirectory error: " + t.getMessage());
        }
    }

    private static synchronized java.util.Map<String, String> getOrLoadErpCache(Context ctx) {
        if (ctx == null) return null;
        try {
            java.io.File f = new java.io.File(ctx.getFilesDir(), "erp_caller_directory.json");
            if (!f.exists()) {
                f = new java.io.File(ctx.getFilesDir(), "ds_caller_db.json");
            }
            if (!f.exists()) return sErpCallerCache;
            long lm = f.lastModified();
            if (sErpCallerCache != null && lm == sErpCacheLastModified) {
                return sErpCallerCache;
            }
            byte[] bytes = new byte[(int) f.length()];
            if (bytes.length == 0) return sErpCallerCache;
            try (java.io.DataInputStream dis = new java.io.DataInputStream(new java.io.FileInputStream(f))) {
                dis.readFully(bytes);
            }
            org.json.JSONObject obj = new org.json.JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
            java.util.Map<String, String> map = new java.util.HashMap<>(obj.length());
            java.util.Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = obj.optString(k, "");
                if (k != null && !v.trim().isEmpty()) {
                    map.put(k, v.trim());
                }
            }
            sErpCallerCache = map;
            sErpCacheLastModified = lm;
        } catch (Throwable ignored) {}
        return sErpCallerCache;
    }

    public static String lookupErpCaller(Context ctx, String p10) {
        if (ctx == null || p10 == null) return null;
        try {
            String clean10 = p10.replaceAll("\\D", "");
            if (clean10.length() < 10) return null;
            clean10 = clean10.substring(clean10.length() - 10);

            java.util.Map<String, String> cache = getOrLoadErpCache(ctx);
            if (cache != null) {
                String cachedName = cache.get(clean10);
                if (cachedName != null && !cachedName.isEmpty()) {
                    return cachedName;
                }
            }

            try {
                SharedPreferences spDir = ctx.getSharedPreferences("ds_erp_directory", Context.MODE_PRIVATE);
                String spName = spDir.getString(clean10, null);
                if (spName != null && !spName.trim().isEmpty()) {
                    return spName.trim();
                }
            } catch (Throwable ignored) {}

            String contactName = DurgaCallScreeningService.getCallerPartyName(ctx, clean10);
            if (contactName != null && !contactName.trim().isEmpty()) {
                return contactName.trim();
            }
        } catch (Throwable ignored) {}
        return null;
    }

    public static boolean isNoNotifyCaller(Context ctx, String p10) {
        if (ctx == null || p10 == null) return false;
        try {
            String clean10 = p10.replaceAll("\\D", "");
            if (clean10.length() < 10) return false;
            clean10 = clean10.substring(clean10.length() - 10);
            java.util.Set<String> set = sNoNotifyCache;
            if (set == null) {
                org.json.JSONObject obj = readInternalJson(ctx, "erp_no_notify_phones.json");
                if (obj == null) return false;
                set = new java.util.HashSet<>(obj.length());
                java.util.Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    if (obj.optBoolean(k, false)) set.add(k);
                }
                sNoNotifyCache = set;
            }
            return set.contains(clean10);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static String getCallerSalesHint(Context ctx, String p10) {
        if (ctx == null || p10 == null) return null;
        try {
            String clean10 = p10.replaceAll("\\D", "");
            if (clean10.length() < 10) return null;
            clean10 = clean10.substring(clean10.length() - 10);
            java.util.Map<String, String> map = sSalesHintsCache;
            if (map == null) {
                org.json.JSONObject obj = readInternalJson(ctx, "erp_caller_sales_hints.json");
                if (obj == null) return null;
                map = new java.util.HashMap<>(obj.length());
                java.util.Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = obj.optString(k, "");
                    if (!v.isEmpty()) map.put(k, v);
                }
                sSalesHintsCache = map;
            }
            return map.get(clean10);
        } catch (Throwable ignored) {
            return null;
        }
    }

    @PluginMethod
    public void getPopupEnabled(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            boolean enabled = sp.getBoolean("call_popup_enabled", true);
            JSObject ret = new JSObject();
            ret.put("enabled", enabled);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("getPopupEnabled error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void getCallState(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            int mode = am != null ? am.getMode() : AudioManager.MODE_NORMAL;
            boolean isInCall = DurgaCallNotificationListener.isAnyCallActive(getContext());
            JSObject ret = new JSObject();
            ret.put("isInCall", isInCall);
            ret.put("mode", mode);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("isInCall", false);
            ret.put("mode", 0);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void checkCallerIdRole(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            boolean held = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager rm = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
                held = rm != null && rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
            }
            boolean notifGranted = true;
            if (Build.VERSION.SDK_INT >= 33) {
                notifGranted = getPermissionState("notifications") == PermissionState.GRANTED;
            }
            boolean notifListenerEnabled = false;
            try {
                String flat = android.provider.Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
                notifListenerEnabled = flat != null && flat.contains(getContext().getPackageName());
            } catch (Throwable ignored) {}

            JSObject ret = new JSObject();
            ret.put("held", held);
            ret.put("notificationsGranted", notifGranted);
            ret.put("notificationListenerEnabled", notifListenerEnabled);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("checkCallerIdRole error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void requestNotificationListener(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                call.reject("Team access required");
                return;
            }
            String flat = android.provider.Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
            boolean enabled = flat != null && flat.contains(getContext().getPackageName());
            if (enabled) {
                JSObject ret = new JSObject();
                ret.put("enabled", true);
                call.resolve(ret);
                return;
            }
            Intent intent = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("enabled", false);
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("requestNotificationListener error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void requestCallerIdRole(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                call.reject("Team access required");
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationsCallback");
                return;
            }
            launchCallScreeningRoleIntent(call);
        } catch (Throwable t) {
            call.reject("requestCallerIdRole error: " + t.getMessage());
        }
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        launchCallScreeningRoleIntent(call);
    }

    private void launchCallScreeningRoleIntent(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager rm = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
                if (rm != null) {
                    if (rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)) {
                        JSObject ret = new JSObject();
                        ret.put("status", "already_granted");
                        ret.put("held", true);
                        call.resolve(ret);
                        return;
                    }
                    Intent intent = rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING);
                    startActivityForResult(call, intent, "callScreeningRoleCallback");
                    return;
                }
            }
            JSObject ret = new JSObject();
            ret.put("status", "unsupported");
            ret.put("held", false);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("launchCallScreeningRoleIntent error: " + t.getMessage());
        }
    }

    @ActivityCallback
    private void callScreeningRoleCallback(PluginCall call, androidx.activity.result.ActivityResult result) {
        try {
            boolean held = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager rm = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
                held = rm != null && rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
            }
            JSObject ret = new JSObject();
            ret.put("status", held ? "granted" : "denied");
            ret.put("held", held);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Callback error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void requestCallScreeningRole(PluginCall call) {
        requestCallerIdRole(call);
    }

    @PluginMethod
    public void getLastDetectedCall(PluginCall call) {
        try {
            if (!isTeamAuthorized()) {
                JSObject ret = new JSObject();
                ret.put("phone", null);
                call.resolve(ret);
                return;
            }
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            String phone = sp.getString("last_call_phone", null);
            String name = sp.getString("last_call_name", "");
            String dir = sp.getString("last_call_dir", "incoming");
            long timestamp = sp.getLong("last_call_time", 0);

            JSObject ret = new JSObject();
            long now = System.currentTimeMillis();
            // Return call if within last 15 minutes (match by phone or caller name)
            if (((phone != null && !phone.isEmpty()) || (name != null && !name.isEmpty())) && (now - timestamp < 15 * 60 * 1000)) {
                ret.put("phone", phone);
                ret.put("name", name != null ? name : "");
                ret.put("direction", dir);
                ret.put("timestamp", timestamp);
                ret.put("ageMs", now - timestamp);
            } else {
                ret.put("phone", null);
            }
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("phone", null);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void clearLastDetectedCall(PluginCall call) {
        try {
            if (!isTeamAuthorized()) { call.reject("Team access required"); return; }
            SharedPreferences sp = getContext().getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            sp.edit().remove("last_call_phone").remove("last_call_name").remove("last_call_dir").remove("last_call_time").apply();
            call.resolve();
        } catch (Throwable t) {
            call.resolve();
        }
    }

    private static String escapeJsString(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "");
    }

    public static void notifyLiveCall(Context context, String phone, String direction) {
        notifyLiveCall(context, phone, "", direction);
    }

    private static void pushLiveCallToCloudBackground(Context context, String callerPhone, String partyName, String direction, boolean active) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        sCloudPushPool.execute(() -> {
            HttpURLConnection conn = null;
            try {
                SharedPreferences sp = appCtx.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
                boolean allowed = sp.getBoolean("is_super_admin", false) || sp.getBoolean("has_crm_access", false);
                if (!allowed) return;
                String staff10 = sp.getString("staff_phone10", "");
                FirebaseUser user = null;
                try { user = FirebaseAuth.getInstance().getCurrentUser(); } catch (Throwable ignored) {}
                if (user == null) return;
                if (staff10 == null || staff10.length() != 10) {
                    String up = user.getPhoneNumber();
                    if (up != null) {
                        String digits = up.replaceAll("\\D", "");
                        if (digits.length() >= 10) staff10 = digits.substring(digits.length() - 10);
                    }
                }
                if (staff10 == null || staff10.length() != 10) return;

                GetTokenResult tokenRes = Tasks.await(user.getIdToken(false), 4, TimeUnit.SECONDS);
                String idToken = tokenRes != null ? tokenRes.getToken() : null;
                if (idToken == null || idToken.isEmpty()) return;

                String urlStr = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/TeamCallSync/" + staff10;
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                conn.setRequestProperty("Authorization", "Bearer " + idToken);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setConnectTimeout(4500);
                conn.setReadTimeout(4500);
                conn.setDoOutput(true);

                org.json.JSONObject fields = new org.json.JSONObject();
                fields.put("staffPhone10", new org.json.JSONObject().put("stringValue", staff10));
                fields.put("callActive", new org.json.JSONObject().put("booleanValue", active));
                fields.put("callerPhone", new org.json.JSONObject().put("stringValue", active && callerPhone != null ? callerPhone : ""));
                fields.put("partyCode", new org.json.JSONObject().put("stringValue", ""));
                fields.put("partyName", new org.json.JSONObject().put("stringValue", active && partyName != null ? partyName : ""));
                fields.put("partyKind", new org.json.JSONObject().put("stringValue", "lookup_on_pc"));
                fields.put("direction", new org.json.JSONObject().put("stringValue", active && direction != null ? direction : "incoming"));
                fields.put("updatedAtMs", new org.json.JSONObject().put("integerValue", String.valueOf(System.currentTimeMillis())));

                byte[] body = new org.json.JSONObject().put("fields", fields).toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body);
                }
                conn.getResponseCode();
            } catch (Throwable ignored) {
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        });
    }

    public static void notifyLiveCall(Context context, String phone, String name, String direction) {
        try {
            if (context == null) return;
            SharedPreferences sp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            if (!sp.getBoolean("is_super_admin", false) && !sp.getBoolean("has_crm_access", false)) {
                return;
            }
            sp.edit()
                .putString("last_call_phone", phone)
                .putString("last_call_name", name != null ? name : "")
                .putString("last_call_dir", direction)
                .putLong("last_call_time", System.currentTimeMillis())
                .apply();
            pushLiveCallToCloudBackground(context, phone, name, direction, true);

            if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
                instance.getBridge().getWebView().post(() -> {
                    try {
                        String safePhone = escapeJsString(phone);
                        String safeName = escapeJsString(name);
                        String safeDirection = escapeJsString(direction);
                        String js = "window.dispatchEvent(new CustomEvent('dsNativeCallDetected', { detail: { phone: '" + safePhone + "', name: '" + safeName + "', direction: '" + safeDirection + "' } }));";
                        instance.getBridge().getWebView().evaluateJavascript(js, null);
                    } catch (Throwable ignored) {}
                });
            }
        } catch (Throwable ignored) {}
    }

    public static void notifyCallDisconnected(Context context) {
        try {
            if (context == null) return;
            SharedPreferences sp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            if (!sp.getBoolean("is_super_admin", false) && !sp.getBoolean("has_crm_access", false)) {
                return;
            }
            sp.edit()
                .remove("last_call_phone")
                .remove("last_call_name")
                .remove("last_call_dir")
                .remove("last_call_time")
                .apply();
            pushLiveCallToCloudBackground(context, "", "", "", false);

            if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
                instance.getBridge().getWebView().post(() -> {
                    try {
                        String js = "window.dispatchEvent(new CustomEvent('dsNativeCallEnded'));";
                        instance.getBridge().getWebView().evaluateJavascript(js, null);
                    } catch (Throwable ignored) {}
                });
            }
        } catch (Throwable ignored) {}
    }

    public static boolean isMonitorEnabled() {
        return isEnabled;
    }

    public static void notifyNewUserLoggedIn(Context context, String phone, String name) {
        try {
            if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
                instance.getBridge().getWebView().post(() -> {
                    try {
                        String safePhone = escapeJsString(phone);
                        String safeName = escapeJsString(name);
                        String js = "window.dispatchEvent(new CustomEvent('dsNewUserLoggedIn', { detail: { phone: '" + safePhone + "', name: '" + safeName + "' } }));";
                        instance.getBridge().getWebView().evaluateJavascript(js, null);
                    } catch (Throwable ignored) {}
                });
            }
        } catch (Throwable ignored) {}
    }
}
