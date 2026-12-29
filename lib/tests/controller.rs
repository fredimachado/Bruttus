use plugin::PluginController;
use soundor::testing::TestController;

#[test]
fn it_is_named_as_configured() {
    let controller = TestController::<PluginController>::new();
    controller.task(|ctx| assert_eq!(ctx.plugin.name, "Bruttus"));
}
