-- Baseline Migration：整合初始選股結果、自選觀察清單與 K 線畫線資料表（完全冪等設計）
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. 市場別與篩選狀態列舉型別
DO $$
BEGIN
    CREATE TYPE market_type AS ENUM ('TWSE', 'NASDAQ', 'NYSE', 'S&P 500', 'US');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE TYPE screening_status AS ENUM ('fetching', 'completed', 'failed', 'closed');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 2. 每日篩選結果 (screening_results)
CREATE TABLE IF NOT EXISTS screening_results (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    date DATE NOT NULL,
    market market_type NOT NULL,
    status screening_status NOT NULL DEFAULT 'fetching',
    assets JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(date, market)
);

ALTER TABLE screening_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access" ON screening_results;
CREATE POLICY "Allow public read access"
ON screening_results
FOR SELECT
USING (true);

-- 3. 自選觀察清單 (watchlists / watchlist_groups / watchlist_items)
CREATE TABLE IF NOT EXISTS watchlists (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 50),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user_sort
    ON watchlists(user_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS watchlist_groups (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    watchlist_id UUID NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 50),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_watchlist_groups_list_sort
    ON watchlist_groups(watchlist_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS watchlist_items (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    watchlist_id UUID NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
    group_id UUID REFERENCES watchlist_groups(id) ON DELETE SET NULL,
    symbol TEXT NOT NULL,
    name TEXT NOT NULL,
    market market_type NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(watchlist_id, symbol)
);

CREATE INDEX IF NOT EXISTS idx_watchlist_items_list_group_sort
    ON watchlist_items(watchlist_id, group_id, sort_order, created_at);

CREATE OR REPLACE FUNCTION check_watchlist_quota()
RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT COUNT(*) FROM watchlists WHERE user_id = NEW.user_id) >= 10 THEN
        RAISE EXCEPTION '每個帳號最多只能建立 10 個觀察清單';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_watchlist_quota ON watchlists;
CREATE TRIGGER trg_check_watchlist_quota
BEFORE INSERT ON watchlists
FOR EACH ROW EXECUTE FUNCTION check_watchlist_quota();

CREATE OR REPLACE FUNCTION check_watchlist_group_quota()
RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT COUNT(*) FROM watchlist_groups WHERE watchlist_id = NEW.watchlist_id) >= 10 THEN
        RAISE EXCEPTION '每個觀察清單最多只能建立 10 個群組';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_watchlist_group_quota ON watchlist_groups;
CREATE TRIGGER trg_check_watchlist_group_quota
BEFORE INSERT ON watchlist_groups
FOR EACH ROW EXECUTE FUNCTION check_watchlist_group_quota();

CREATE OR REPLACE FUNCTION check_watchlist_item_quota()
RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT COUNT(*) FROM watchlist_items WHERE watchlist_id = NEW.watchlist_id) >= 100 THEN
        RAISE EXCEPTION '每個觀察清單最多只能加入 100 檔標的';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_watchlist_item_quota ON watchlist_items;
CREATE TRIGGER trg_check_watchlist_item_quota
BEFORE INSERT ON watchlist_items
FOR EACH ROW EXECUTE FUNCTION check_watchlist_item_quota();

ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE watchlist_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE watchlist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner full access on watchlists" ON watchlists;
CREATE POLICY "Owner full access on watchlists"
ON watchlists
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owner full access on watchlist_groups" ON watchlist_groups;
CREATE POLICY "Owner full access on watchlist_groups"
ON watchlist_groups
FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM watchlists w
        WHERE w.id = watchlist_groups.watchlist_id
          AND w.user_id = auth.uid()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM watchlists w
        WHERE w.id = watchlist_groups.watchlist_id
          AND w.user_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Owner full access on watchlist_items" ON watchlist_items;
CREATE POLICY "Owner full access on watchlist_items"
ON watchlist_items
FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM watchlists w
        WHERE w.id = watchlist_items.watchlist_id
          AND w.user_id = auth.uid()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM watchlists w
        WHERE w.id = watchlist_items.watchlist_id
          AND w.user_id = auth.uid()
    )
);

-- 4. K 線圖互動畫線資料表 (chart_drawings)
CREATE TABLE IF NOT EXISTS chart_drawings (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    tool_type TEXT NOT NULL CHECK (tool_type IN ('horizontal', 'path')),
    points JSONB NOT NULL CHECK (
        jsonb_typeof(points) = 'array'
        AND (
            (tool_type = 'horizontal' AND jsonb_array_length(points) = 1)
            OR (tool_type = 'path' AND jsonb_array_length(points) BETWEEN 2 AND 50)
        )
    ),
    style JSONB NOT NULL DEFAULT '{"color":"#3b82f6","lineWidth":2,"lineStyle":"solid"}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chart_drawings_user_symbol
    ON chart_drawings(user_id, symbol, created_at);

CREATE OR REPLACE FUNCTION check_chart_drawing_quota()
RETURNS TRIGGER AS $$
BEGIN
    IF (
        SELECT COUNT(*)
        FROM chart_drawings
        WHERE user_id = NEW.user_id AND symbol = NEW.symbol
    ) >= 50 THEN
        RAISE EXCEPTION '每檔股票最多只能建立 50 條畫線';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_chart_drawing_quota ON chart_drawings;
CREATE TRIGGER trg_check_chart_drawing_quota
BEFORE INSERT ON chart_drawings
FOR EACH ROW EXECUTE FUNCTION check_chart_drawing_quota();

ALTER TABLE chart_drawings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner full access on chart_drawings" ON chart_drawings;
CREATE POLICY "Owner full access on chart_drawings"
ON chart_drawings
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);
