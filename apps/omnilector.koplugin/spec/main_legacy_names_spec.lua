local helper = require("spec_helper")
local stubs = require("spec.koreader_stubs")
local OmnilectorSync = require("main")
local lfs = require("lfs")

-- An install from before the plugin was renamed keeps its settings (sign-in,
-- sync folder) and its library database and covers.
describe("legacy readest names", function()
    local saved_localsend
    before_each(function()
        helper.reset()
        stubs.reset()
        saved_localsend = package.loaded["omnilector_localsend"]
        package.loaded["omnilector_localsend"] = { init = function() end }
    end)
    after_each(function()
        package.loaded["omnilector_localsend"] = saved_localsend
    end)

    local function init()
        local plugin = setmetatable({
            path = ".",
            ui = { menu = { registerToMainMenu = function() end } },
            registerFileDialogButton = function() end,
        }, { __index = OmnilectorSync })
        plugin:init()
        return plugin
    end

    local function settings_dir()
        return require("datastorage"):getSettingsDir()
    end

    it("moves readest_sync to omnilector_sync", function()
        G_reader_settings:saveSetting("readest_sync", { auto_sync = false, user_id = "u1" })

        local plugin = init()

        assert.are.equal("u1", plugin.settings.user_id)
        assert.are.equal("u1", G_reader_settings:readSetting("omnilector_sync").user_id)
        assert.is_nil(G_reader_settings:readSetting("readest_sync"))
    end)

    it("keeps settings already saved under the new name", function()
        G_reader_settings:saveSetting("readest_sync", { user_id = "old" })
        G_reader_settings:saveSetting("omnilector_sync", { user_id = "new" })

        local plugin = init()

        assert.are.equal("new", plugin.settings.user_id)
    end)

    it("renames the library database and covers folder", function()
        local dir = settings_dir()
        local f = assert(io.open(dir .. "/readest_library.sqlite3", "w"))
        f:write("db")
        f:close()
        assert(lfs.mkdir(dir .. "/readest_covers"))

        init()

        assert.is_not_nil(lfs.attributes(dir .. "/omnilector_library.sqlite3"))
        assert.is_not_nil(lfs.attributes(dir .. "/omnilector_covers"))
        assert.is_nil(lfs.attributes(dir .. "/readest_library.sqlite3"))
    end)
end)
