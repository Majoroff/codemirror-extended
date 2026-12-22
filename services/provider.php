<?php

/**
 * @package     Joomla.Plugin
 * @subpackage  System.CodeMirrorExtended
 *
 * @copyright   (C) 2026 joomla.center
 * @license     GNU General Public License version 2 or later
 */

defined('_JEXEC') or die;

use Joomla\Plugin\System\CodeMirrorExtended\Extension\CodeMirrorExtended;
use Joomla\CMS\Extension\PluginInterface;
use Joomla\CMS\Factory;
use Joomla\CMS\Plugin\PluginHelper;
use Joomla\DI\Container;
use Joomla\DI\ServiceProviderInterface;
use Joomla\Event\DispatcherInterface;

return new class () implements ServiceProviderInterface {
    public function register(Container $container): void
    {
        $container->set(
            PluginInterface::class,
            static function (Container $container): PluginInterface {
                $plugin = new CodeMirrorExtended(
                    $container->get(DispatcherInterface::class),
                    (array) PluginHelper::getPlugin('system', 'codemirrorextended')
                );

                $plugin->setApplication(Factory::getApplication());

                return $plugin;
            }
        );
    }
};
